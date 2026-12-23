import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"

import { mapAliases, mappedDirectory, mapPrefixes, SOURCE_CONDITIONS } from "./package-map"
import { findWorkspace, packageRootOf, storePackages } from "./workspace"
import { isRecord } from "./narrow"

export class EnvironmentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EnvironmentError"
  }
}

export type ProjectAlias = {
  name: string
  specifier: string
  dir: string | null
}

export type ConsumerRuntime = {
  tailwindNode: string
  tailwindOxide: string
  react: string
  reactServer: string
  tailwindPackage: string | null
  tailwindVersion: string
  reactVersion: string
}

/** A namespace of components.json: shadcn takes a URL, or an object with query params and headers. */
export type RegistryConfig = {
  url: string
  params: Record<string, string>
  headers: Record<string, string>
}

export type PackageImports = {
  dir: string
  map: unknown
}

/**
 * Where the project's packages resolve from: its own folders first, then the stylesheet's package, the
 * workspace root and every workspace package, then pnpm's and Bun's stores under the workspace roots.
 */
export type Resolution = {
  bases: string[]
  stores: string[]
}

export type MockupProject = {
  root: string
  css: string
  tsconfig: string
  entry: string | null
  aliases: ProjectAlias[]
  pathPrefixes: string[]
  imports: PackageImports | null
  registries: Record<string, RegistryConfig>
  style: string | null
  iconLibrary: string | null
  dependencies: Set<string>
  resolution: Resolution
  runtime: ConsumerRuntime
}

export type ProjectOptions = {
  cwd: string
  project?: string | undefined
  css?: string | undefined
  tsconfig?: string | undefined
  tailwind?: string | undefined
}

/**
 * A tsconfig's `paths`. Each entry carries the folder its target resolves from and the tsconfig that declares it;
 * an entry without them resolves from `base`.
 */
export type TsconfigPaths = {
  base: string
  entries: TsconfigPathEntry[]
}

export type TsconfigPathEntry = { pattern: string; target: string; base?: string; source?: string }

const JSONC = /("(?:\\[\s\S]|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(\s*[}\]])/g

export function parseJsonc(text: string): unknown {
  return JSON.parse(text.replace(JSONC, (_match: string, quoted?: string, tail?: string) => quoted ?? tail ?? ""))
}

function readJsonc(path: string): unknown {
  return parseJsonc(readFileSync(path, "utf8"))
}

export function toPosix(path: string): string {
  return path.replaceAll("\\", "/")
}

export function displayPath(path: string, cwd: string): string {
  const shown = relative(cwd, path)
  return toPosix(shown === "" ? "." : shown)
}

function findUp(start: string, name: string): string | null {
  let current = resolve(start)
  for (;;) {
    const candidate = join(current, name)
    if (existsSync(candidate)) return candidate
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function stringEntries(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  )
}

function registryConfig(value: unknown): RegistryConfig | null {
  if (typeof value === "string") return { url: value, params: {}, headers: {} }
  if (!isRecord(value) || typeof value["url"] !== "string") return null
  return { url: value["url"], params: stringEntries(value["params"]), headers: stringEntries(value["headers"]) }
}

type ComponentsDocument = {
  css: string | null
  style: string | null
  iconLibrary: string | null
  aliases: Record<string, string>
  registries: Record<string, RegistryConfig>
}

const NO_COMPONENTS: ComponentsDocument = { css: null, style: null, iconLibrary: null, aliases: {}, registries: {} }

function readComponents(path: string): ComponentsDocument {
  const parsed = readJsonc(path)
  const document = isRecord(parsed) ? parsed : {}
  const tailwind = isRecord(document["tailwind"]) ? document["tailwind"] : {}
  const style = typeof document["style"] === "string" ? document["style"] : null
  const registries: Record<string, RegistryConfig> = {}
  for (const [name, value] of Object.entries(isRecord(document["registries"]) ? document["registries"] : {})) {
    const config = registryConfig(value)
    if (config !== null) registries[name] = { ...config, url: config.url.replaceAll("{style}", style ?? "default") }
  }
  return {
    css: typeof tailwind["css"] === "string" && tailwind["css"] !== "" ? tailwind["css"] : null,
    style,
    iconLibrary: typeof document["iconLibrary"] === "string" ? document["iconLibrary"] : null,
    aliases: stringEntries(document["aliases"]),
    registries,
  }
}

function compilerOptionsOf(path: string): Record<string, unknown> {
  const parsed = readJsonc(path)
  return isRecord(parsed) && isRecord(parsed["compilerOptions"]) ? parsed["compilerOptions"] : {}
}

function existingFile(path: string): string | null {
  return existsSync(path) && statSync(path).isFile() ? path : null
}

function relativeExtends(from: string, extended: string): string | null {
  const candidate = resolve(dirname(from), extended)
  if (existsSync(candidate)) return candidate
  return existsSync(`${candidate}.json`) ? `${candidate}.json` : null
}

function packageTsconfig(dir: string): string | null {
  const manifest = join(dir, "package.json")
  const parsed = existsSync(manifest) ? readJsonc(manifest) : null
  const named = isRecord(parsed) && typeof parsed["tsconfig"] === "string" ? parsed["tsconfig"] : null
  return (named === null ? null : existingFile(join(dir, named))) ?? existingFile(join(dir, "tsconfig.json"))
}

// Spec: TypeScript resolves a bare `extends` like a module from the tsconfig's folder: the package's exports, then the
// file itself, with .json added, then the package's own tsconfig (its package.json "tsconfig" field, or tsconfig.json).
function packageExtends(from: string, extended: string): string | null {
  const require = createRequire(from)
  for (const id of [extended, `${extended}.json`, `${extended}/tsconfig.json`]) {
    try {
      const file = existingFile(require.resolve(id))
      if (file !== null && file.endsWith(".json")) return file
    } catch {
      // Spec: a candidate the exports map doesn't list is tried as a path below.
    }
  }
  let current = dirname(from)
  for (;;) {
    const candidate = join(current, "node_modules", extended)
    const found =
      existingFile(candidate) ??
      existingFile(`${candidate}.json`) ??
      (existsSync(candidate) && statSync(candidate).isDirectory() ? packageTsconfig(candidate) : null)
    if (found !== null) return found
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function resolveExtends(from: string, extended: string): string | null {
  if (extended.startsWith(".") || isAbsolute(extended)) return relativeExtends(from, extended)
  return packageExtends(from, extended)
}

// Spec: TypeScript merges an `extends` array in order, so the last one's options win: it comes first here.
function parentsOf(path: string): string[] {
  const parsed = readJsonc(path)
  const extended = isRecord(parsed) ? parsed["extends"] : undefined
  const names = typeof extended === "string" ? [extended] : Array.isArray(extended) ? extended : []
  return names
    .filter((name): name is string => typeof name === "string")
    .map((name) => resolveExtends(path, name))
    .filter((parent) => parent !== null)
    .toReversed()
}

function configChain(tsconfig: string, seen = new Set<string>()): string[] {
  if (seen.has(tsconfig) || !existsSync(tsconfig)) return []
  seen.add(tsconfig)
  return [tsconfig, ...parentsOf(tsconfig).flatMap((parent) => configChain(parent, seen))]
}

function relativeParentOf(path: string): string | null {
  const parsed = readJsonc(path)
  const extended = isRecord(parsed) ? parsed["extends"] : undefined
  return typeof extended === "string" && extended.startsWith(".") ? relativeExtends(path, extended) : null
}

/** The tsconfig in the `extends` chain from `tsconfig` that sets `baseUrl`, which TypeScript 7 no longer accepts. */
export function baseUrlSource(tsconfig: string): string | null {
  return configChain(tsconfig).find((config) => typeof compilerOptionsOf(config)["baseUrl"] === "string") ?? null
}

function setsJsx(tsconfig: string): boolean {
  if (typeof compilerOptionsOf(tsconfig)["jsx"] === "string") return true
  const parent = relativeParentOf(tsconfig)
  return parent !== null && setsJsx(parent)
}

/**
 * A root tsconfig.json that only lists references (Vite's template keeps the app's options in tsconfig.app.json)
 * can't type-check a .tsx file on its own: use the referenced config that sets jsx, as tsc -b would.
 */
export function checkTsconfig(tsconfig: string): string {
  const parsed = readJsonc(tsconfig)
  const references = isRecord(parsed) && Array.isArray(parsed["references"]) ? parsed["references"] : []
  if (references.length === 0 || setsJsx(tsconfig)) return tsconfig
  for (const reference of references) {
    if (!isRecord(reference) || typeof reference["path"] !== "string") continue
    const target = resolve(dirname(tsconfig), reference["path"])
    const file = existsSync(target) && statSync(target).isDirectory() ? join(target, "tsconfig.json") : target
    if (existsSync(file) && setsJsx(file)) return file
  }
  return tsconfig
}

// Spec: TypeScript 5.5 replaces ${configDir} in paths and baseUrl with the folder of the tsconfig being compiled, so
// a shared config in a package can point at each project's own sources.
function withConfigDir(value: string, leaf: string): string {
  return value.replaceAll("${configDir}", dirname(leaf))
}

function pathEntries(tsconfig: string, base: string, leaf: string): TsconfigPathEntry[] {
  const paths = compilerOptionsOf(tsconfig)["paths"]
  const entries: TsconfigPathEntry[] = []
  for (const [pattern, targets] of Object.entries(isRecord(paths) ? paths : {})) {
    if (!Array.isArray(targets)) continue
    for (const target of targets) {
      if (typeof target === "string")
        entries.push({ pattern, target: withConfigDir(target, leaf), base, source: tsconfig })
    }
  }
  return entries
}

function baseOf(tsconfig: string, leaf = tsconfig): string {
  const baseUrl = compilerOptionsOf(tsconfig)["baseUrl"]
  return typeof baseUrl === "string" ? resolve(dirname(tsconfig), withConfigDir(baseUrl, leaf)) : dirname(tsconfig)
}

// Spec: what versions up to 0.5.0 read: the first config of a chain of relative `extends` with paths, from its own
// base. It comes first, so a project resolves as it did; what TypeScript reads beyond it only adds candidates.
function firstRelativePaths(tsconfig: string, leaf = tsconfig): TsconfigPathEntry[] {
  const entries = pathEntries(tsconfig, baseOf(tsconfig, leaf), leaf)
  if (entries.length > 0) return entries
  const parent = relativeParentOf(tsconfig)
  return parent === null ? [] : firstRelativePaths(parent, leaf)
}

function entryKey(entry: TsconfigPathEntry): string {
  return JSON.stringify([entry.pattern, resolve(entry.base ?? "", entry.target)])
}

function typescriptPaths(tsconfig: string): TsconfigPathEntry[] {
  const chain = configChain(tsconfig)
  const declaring = chain.find((config) => isRecord(compilerOptionsOf(config)["paths"]))
  if (declaring === undefined) return []
  const withBaseUrl = chain.find((config) => typeof compilerOptionsOf(config)["baseUrl"] === "string")
  return pathEntries(
    declaring,
    withBaseUrl === undefined ? dirname(declaring) : baseOf(withBaseUrl, tsconfig),
    tsconfig,
  )
}

/**
 * A tsconfig's paths. TypeScript takes them from the nearest config of the `extends` chain (relative, a package, or
 * an array) that sets `paths`, resolved from the nearest `baseUrl` or else from that config's folder; every target
 * of a pattern is a candidate, in order.
 */
export function readTsconfigPaths(tsconfig: string): TsconfigPaths {
  const entries = firstRelativePaths(tsconfig)
  const known = new Set(entries.map(entryKey))
  for (const entry of typescriptPaths(tsconfig)) {
    if (!known.has(entryKey(entry))) entries.push(entry)
  }
  return { base: entries[0]?.base ?? baseOf(tsconfig), entries }
}

function entryBase(paths: TsconfigPaths, entry: TsconfigPathEntry): string {
  return entry.base ?? paths.base
}

function directoryOrNull(path: string): string | null {
  return existsSync(path) && statSync(path).isDirectory() ? path : null
}

/**
 * Node's subpath imports (`"imports": { "#components/*": "./src/components/*" }`) in the project's package.json,
 * which TypeScript and Bun read as aliases too.
 */
export function readPackageImports(start: string): PackageImports | null {
  const dir = packageRootOf(start)
  if (dir === null) return null
  const parsed = readJsonc(join(dir, "package.json"))
  const map = isRecord(parsed) ? parsed["imports"] : undefined
  return isRecord(map) ? { dir, map } : null
}

function importsDirectory(specifier: string, imports: PackageImports | null): string | null {
  if (imports === null || !specifier.startsWith("#")) return null
  const target = mappedDirectory(imports.map, specifier, SOURCE_CONDITIONS)
  if (target === null || !target.startsWith(".")) return null
  return directoryOrNull(resolve(imports.dir, target))
}

function aliasDirectory(specifier: string, paths: TsconfigPaths, imports: PackageImports | null): string | null {
  return pathsDirectory(specifier, paths) ?? importsDirectory(specifier, imports)
}

/** The files or folders a specifier may stand for through the tsconfig's paths, the longest matching pattern first. */
export function matchPaths(paths: TsconfigPaths, specifier: string): string[] {
  const found: { prefix: number; path: string }[] = []
  for (const entry of paths.entries) {
    const { pattern, target } = entry
    const star = pattern.indexOf("*")
    if (star === -1) {
      if (specifier === pattern) {
        found.push({ prefix: Number.POSITIVE_INFINITY, path: resolve(entryBase(paths, entry), target) })
      }
      continue
    }
    const prefix = pattern.slice(0, star)
    const suffix = pattern.slice(star + 1)
    if (specifier.length < pattern.length - 1 || !specifier.startsWith(prefix) || !specifier.endsWith(suffix)) continue
    const rest = specifier.slice(prefix.length, specifier.length - suffix.length)
    found.push({
      prefix: star,
      path: resolve(
        entryBase(paths, entry),
        target.replace("*", () => rest),
      ),
    })
  }
  return found.toSorted((left, right) => right.prefix - left.prefix).map(({ path }) => path)
}

const SOURCE_EXTENSIONS = ["", ".tsx", ".ts", ".jsx", ".js", ".mjs", ".json", "/index.tsx", "/index.ts", "/index.js"]

export function sourceFileAt(path: string): string | undefined {
  return SOURCE_EXTENSIONS.map((extension) => `${path}${extension}`).find(
    (file) => existsSync(file) && statSync(file).isFile(),
  )
}

function pathsCandidates(specifier: string, paths: TsconfigPaths): { entry: TsconfigPathEntry; dir: string }[] {
  const found: { entry: TsconfigPathEntry; dir: string }[] = []
  for (const entry of paths.entries) {
    const { pattern, target } = entry
    if (pattern.endsWith("/*")) {
      const prefix = pattern.slice(0, -1)
      if (!`${specifier}/`.startsWith(prefix)) continue
      const rest = specifier.slice(prefix.length - 1)
      found.push({ entry, dir: resolve(entryBase(paths, entry), `${target.replace(/\/?\*$/, "")}/${rest}`) })
    } else if (specifier === pattern) found.push({ entry, dir: resolve(entryBase(paths, entry), target) })
  }
  return found
}

function pathsDirectory(specifier: string, paths: TsconfigPaths): string | null {
  return pathsCandidates(specifier, paths).find(({ dir }) => directoryOrNull(dir) !== null)?.dir ?? null
}

function quotedList(values: string[]): string {
  return values.map((value) => `"${value}"`).join(", ")
}

/** Where the tsconfig's paths send a specifier, naming the tsconfig that declares them; null when no pattern matches it. */
export function pathsTargets(project: MockupProject, specifier: string, cwd: string): string | null {
  const candidates = pathsCandidates(specifier, readTsconfigPaths(project.tsconfig))
  if (candidates.length === 0) return null
  const patterns = [...new Set(candidates.map(({ entry }) => entry.pattern))]
  const sources = [...new Set(candidates.map(({ entry }) => displayPath(entry.source ?? project.tsconfig, cwd)))]
  const tried = candidates.map(({ dir }) => displayPath(dir, cwd))
  return `"${specifier}" matches ${quotedList(patterns)} in the paths of ${sources.join(", ")}, which send it to ${tried.join(", ")}`
}

/** Why an import the bundle couldn't resolve doesn't go through the project's aliases; null for any other import. */
export function unresolvedImport(project: MockupProject, specifier: string, cwd: string): string | null {
  const targets = pathsTargets(project, specifier, cwd)
  if (targets !== null) return `${targets}, and no source file is there`
  const alias = project.aliases.find(
    (entry) => specifier === entry.specifier || specifier.startsWith(`${entry.specifier}/`),
  )
  if (alias === undefined) return null
  return `"${specifier}" starts with components.json's "${alias.name}" alias, and no entry of compilerOptions.paths in ${displayPath(project.tsconfig, cwd)} or its extends chain matches it`
}

/** A failed bundle, with a hint for each import it couldn't resolve that goes through the project's aliases. */
export function bundleFailure(project: MockupProject, details: string): EnvironmentError {
  const specifiers = [...details.matchAll(/resolve[^"'\n]*["']([^"'\n]+)["']/gi)].map((match) => match[1] ?? "")
  const hints = [...new Set(specifiers)]
    .map((specifier) => unresolvedImport(project, specifier, project.root))
    .filter((hint) => hint !== null)
  return new EnvironmentError(
    ["the mockup bundle failed:", details, ...hints.map((hint) => `hint: ${hint}`)].join("\n"),
  )
}

/** Why an alias of components.json reaches no folder, naming the tsconfig it goes through; null when it does. */
export function aliasProblem(project: MockupProject, alias: ProjectAlias, cwd: string): string | null {
  if (alias.dir !== null) return null
  const shown = `components.json's "${alias.name}" alias, "${alias.specifier}",`
  const targets = pathsTargets(project, alias.specifier, cwd)
  if (targets !== null) return `${shown} reaches no folder: ${targets}, and none of them is a folder`
  if (alias.specifier.startsWith("#") && project.imports !== null) {
    return `${shown} reaches no folder through the imports of ${displayPath(join(project.imports.dir, "package.json"), cwd)}`
  }
  return `${shown} matches no entry of compilerOptions.paths in ${displayPath(project.tsconfig, cwd)} or its extends chain`
}

function aliasesFromPaths(paths: TsconfigPaths, imports: PackageImports | null): ProjectAlias[] {
  const aliases: ProjectAlias[] = []
  for (const entry of paths.entries) {
    if (!entry.pattern.endsWith("/*")) continue
    const specifier = entry.pattern.slice(0, -2)
    const dir = directoryOrNull(resolve(entryBase(paths, entry), entry.target.replace(/\/?\*$/, "")))
    const known = aliases.find((alias) => alias.specifier === specifier)
    if (known === undefined) aliases.push({ name: specifier, specifier, dir })
    else known.dir ??= dir
  }
  for (const { specifier, target } of imports === null ? [] : mapAliases(imports.map, SOURCE_CONDITIONS)) {
    if (aliases.some((alias) => alias.specifier === specifier) || !target.startsWith(".")) continue
    aliases.push({ name: specifier, specifier, dir: directoryOrNull(resolve(imports?.dir ?? "", target)) })
  }
  return aliases
}

function readAliases(
  declared: Record<string, string>,
  paths: TsconfigPaths,
  imports: PackageImports | null,
): ProjectAlias[] {
  const aliases = Object.entries(declared).map(([name, specifier]) => ({
    name,
    specifier,
    dir: aliasDirectory(specifier, paths, imports),
  }))
  for (const alias of aliases) {
    if (alias.dir !== null && !statSync(alias.dir).isDirectory()) alias.dir = null
  }
  return aliases
}

function findEntry(root: string, css: string): string | null {
  const cssDir = dirname(css)
  const candidates = [
    join(cssDir, "main.tsx"),
    join(cssDir, "index.tsx"),
    join(cssDir, "App.tsx"),
    join(cssDir, "app.tsx"),
    join(cssDir, "layout.tsx"),
    join(root, "src", "main.tsx"),
    join(root, "src", "index.tsx"),
    join(root, "src", "App.tsx"),
    join(root, "src", "app", "layout.tsx"),
    join(root, "app", "layout.tsx"),
    join(root, "app", "page.tsx"),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  const html = join(root, "index.html")
  if (existsSync(html)) {
    const script = readFileSync(html, "utf8").match(/<script[^>]+src=["']([^"']+)["']/i)
    if (script?.[1] !== undefined) {
      const resolved = resolve(root, script[1])
      if (existsSync(resolved)) return resolved
    }
  }
  return null
}

function readDependencies(root: string): Set<string> {
  const names = new Set<string>()
  const path = join(root, "package.json")
  if (!existsSync(path)) return names
  const parsed = readJsonc(path)
  const document = isRecord(parsed) ? parsed : {}
  for (const key of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
    const field = document[key]
    if (!isRecord(field)) continue
    for (const name of Object.keys(field)) names.add(name)
  }
  return names
}

/** What the project or another package of its workspace declares, which a fetched item may import. */
export function declaredPackages(project: MockupProject): Set<string> {
  const names = new Set(project.dependencies)
  for (const base of project.resolution.bases) for (const name of readDependencies(base)) names.add(name)
  return names
}

function packageDirectory(base: string, specifier: string): string | null {
  const require = createRequire(join(base, "package.json"))
  try {
    return dirname(realpathSync(require.resolve(`${specifier}/package.json`)))
  } catch {
    return packageDirectoryOfEntry(require, specifier)
  }
}

// Workaround: some packages don't export their package.json, so the entry's directory is walked up to the first manifest.
function packageDirectoryOfEntry(require: NodeRequire, specifier: string): string | null {
  let current: string
  try {
    current = dirname(realpathSync(require.resolve(specifier)))
  } catch {
    return null
  }
  for (;;) {
    if (existsSync(join(current, "package.json"))) return current
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function packageEntry(base: string, specifier: string): string | null {
  const require = createRequire(join(base, "package.json"))
  try {
    return require.resolve(specifier)
  } catch {
    return null
  }
}

function throughTailwindPlugin(base: string, specifier: string): string | null {
  for (const plugin of ["@tailwindcss/vite", "@tailwindcss/postcss"]) {
    const pluginDir = packageDirectory(base, plugin)
    if (pluginDir === null) continue
    const found = packageDirectory(pluginDir, specifier)
    if (found !== null) return found
  }
  return null
}

function firstPresent<T>(bases: string[], find: (base: string) => T | null): T | null {
  for (const base of bases) {
    const found = find(base)
    if (found !== null) return found
  }
  return null
}

function readVersion(directory: string): string {
  const parsed = readJsonc(join(directory, "package.json"))
  const document = isRecord(parsed) ? parsed : {}
  return typeof document["version"] === "string" ? document["version"] : "unknown"
}

export function bareName(id: string): string | null {
  if (/^(?:[./#~\\]|@\/)/.test(id) || id.includes(":")) return null
  const parts = id.split("/")
  if (!id.startsWith("@")) return parts[0] === "" ? null : (parts[0] ?? null)
  return parts.length > 1 && parts[1] !== "" ? `${parts[0] ?? ""}/${parts[1] ?? ""}` : null
}

export function installedAbove(base: string, name: string): boolean {
  let current = resolve(base)
  for (;;) {
    if (existsSync(join(current, "node_modules", name))) return true
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
}

export type LocatedPackage = {
  name: string
  dir: string
  from: string
}

/** A package's folder, and a folder that resolves it and its own dependencies, from the first base or store that has it. */
/** The major version of a package the project resolves, or `null` when it isn't installed. */
export function installedMajor(project: MockupProject, name: string): number | null {
  const located = locatePackage(project.resolution, name)
  if (located === null) return null
  const manifest = readJsonc(join(located.dir, "package.json"))
  const version = isRecord(manifest) && typeof manifest["version"] === "string" ? manifest["version"] : ""
  const major = Number.parseInt(version, 10)
  return Number.isNaN(major) ? null : major
}

export function locatePackage(resolution: Resolution, name: string): LocatedPackage | null {
  for (const base of resolution.bases) {
    const dir = packageDirectory(base, name)
    if (dir !== null) return { name, dir, from: base }
  }
  for (const store of resolution.stores) {
    const entry = storePackages(store, name)[0]
    if (entry !== undefined) return { name, dir: entry.dir, from: entry.from }
  }
  return null
}

function locatedDirectory(resolution: Resolution, name: string): string | null {
  return locatePackage(resolution, name)?.dir ?? null
}

function locatedEntry(resolution: Resolution, name: string): string | null {
  const located = locatePackage(resolution, name)
  return located === null ? null : packageEntry(located.from, name)
}

function resolveTailwind(resolution: Resolution, root: string, forced: string | null) {
  const bases = forced === null ? resolution.bases : [forced]
  const scoped: Resolution = forced === null ? resolution : { bases, stores: [] }
  const tailwindNode =
    locatedDirectory(scoped, "@tailwindcss/node") ??
    firstPresent(bases, (base) => throughTailwindPlugin(base, "@tailwindcss/node"))
  const tailwindOxide =
    (tailwindNode === null ? null : packageDirectory(tailwindNode, "@tailwindcss/oxide")) ??
    locatedDirectory(scoped, "@tailwindcss/oxide") ??
    firstPresent(bases, (base) => throughTailwindPlugin(base, "@tailwindcss/oxide"))
  if (tailwindNode === null || tailwindOxide === null) {
    throw new EnvironmentError(
      forced === null
        ? `Tailwind is not installed for ${root} or its workspace: add tailwindcss (with @tailwindcss/node and @tailwindcss/oxide) or @tailwindcss/vite to the project, or pass --tailwind <dir> with the folder of a package that has it.`
        : `--tailwind ${forced}: @tailwindcss/node and @tailwindcss/oxide do not resolve from it; pass the folder of a package that depends on tailwindcss and @tailwindcss/vite or @tailwindcss/postcss.`,
    )
  }
  const tailwindPackage =
    (forced === null ? null : packageDirectory(forced, "tailwindcss")) ??
    packageDirectory(tailwindNode, "tailwindcss") ??
    locatedDirectory(scoped, "tailwindcss")
  return { tailwindNode, tailwindOxide, tailwindPackage }
}

function resolveRuntime(resolution: Resolution, root: string, forcedTailwind: string | null): ConsumerRuntime {
  const { tailwindNode, tailwindOxide, tailwindPackage } = resolveTailwind(resolution, root, forcedTailwind)
  const reactDir = locatedDirectory(resolution, "react")
  const reactDomDir = locatedDirectory(resolution, "react-dom")
  const reactEntry = locatedEntry(resolution, "react")
  if (reactDir === null || reactDomDir === null || reactEntry === null) {
    throw new EnvironmentError(`React is not installed for ${root}: add react and react-dom to the project.`)
  }
  const reactServer = packageEntry(reactDomDir, "react-dom/server") ?? locatedEntry(resolution, "react-dom/server")
  if (reactServer === null) throw new EnvironmentError(`react-dom/server does not resolve from ${reactDomDir}`)
  return {
    tailwindNode: packageEntry(tailwindNode, "@tailwindcss/node") ?? join(tailwindNode, "dist", "index.mjs"),
    tailwindOxide: packageEntry(tailwindOxide, "@tailwindcss/oxide") ?? join(tailwindOxide, "index.js"),
    react: reactEntry,
    reactServer,
    tailwindPackage,
    tailwindVersion: tailwindPackage === null ? readVersion(tailwindNode) : readVersion(tailwindPackage),
    reactVersion: readVersion(reactDir),
  }
}

export function projectResolution(root: string, css: string, entry: string | null): Resolution {
  const cssPackage = packageRootOf(css)
  const workspaces = [findWorkspace(root), cssPackage === null ? null : findWorkspace(cssPackage)].filter(
    (workspace) => workspace !== null,
  )
  const bases = [root, dirname(css)]
  if (cssPackage !== null) bases.push(cssPackage)
  if (entry !== null) bases.push(dirname(entry))
  for (const workspace of workspaces) bases.push(workspace.root, ...workspace.packages)
  const stores = [root, ...workspaces.map((workspace) => workspace.root)]
  return { bases: [...new Set(bases)], stores: [...new Set(stores)] }
}

function forcedTailwindDirectory(cwd: string, value: string | undefined): string | null {
  if (value === undefined) return null
  const dir = resolve(cwd, value)
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new EnvironmentError(`--tailwind ${dir} is not a folder`)
  return basename(dir) === "node_modules" ? dirname(dir) : dir
}

function projectTsconfig(options: ProjectOptions, root: string, css: string): string {
  if (options.tsconfig !== undefined) {
    const file = resolve(options.cwd, options.tsconfig)
    if (!existsSync(file)) throw new EnvironmentError(`--tsconfig ${file} does not exist`)
    return statSync(file).isDirectory() ? join(file, "tsconfig.json") : file
  }
  const tsconfig = findUp(root, "tsconfig.json") ?? findUp(dirname(css), "tsconfig.json")
  if (tsconfig === null) {
    throw new EnvironmentError(
      `no tsconfig.json above ${root}; the mockup reads the project's aliases from it (or pass --tsconfig <file>)`,
    )
  }
  return tsconfig
}

export function findProject(options: ProjectOptions): MockupProject {
  const start = options.project === undefined ? resolve(options.cwd) : resolve(options.cwd, options.project)
  const componentsFile =
    options.project === undefined
      ? findUp(start, "components.json")
      : existsSync(join(start, "components.json"))
        ? join(start, "components.json")
        : null
  if (componentsFile === null && options.css === undefined) {
    throw new EnvironmentError(`no components.json in ${start} or above it; pass --project <dir> or --css <stylesheet>`)
  }
  const root = componentsFile === null ? start : dirname(componentsFile)
  const components = componentsFile === null ? NO_COMPONENTS : readComponents(componentsFile)
  const css =
    options.css === undefined
      ? components.css === null
        ? null
        : resolve(root, components.css)
      : resolve(options.cwd, options.css)
  if (css === null) throw new EnvironmentError(`${componentsFile} has no tailwind.css; pass --css <stylesheet>`)
  if (!existsSync(css)) throw new EnvironmentError(`the stylesheet ${css} does not exist`)

  const tsconfig = projectTsconfig(options, root, css)
  const paths = readTsconfigPaths(tsconfig)
  const imports = readPackageImports(root)
  const aliases =
    componentsFile === null ? aliasesFromPaths(paths, imports) : readAliases(components.aliases, paths, imports)
  const pathPrefixes = [
    ...new Set([
      ...paths.entries.map(({ pattern }) => (pattern.endsWith("/*") ? pattern.slice(0, -1) : pattern)),
      ...(imports === null ? [] : mapPrefixes(imports.map)),
    ]),
  ]
  const entry = findEntry(root, css)
  const resolution = projectResolution(root, css, entry)
  return {
    root,
    css,
    tsconfig,
    entry,
    aliases,
    pathPrefixes,
    imports,
    registries: components.registries,
    style: components.style,
    iconLibrary: components.iconLibrary,
    dependencies: readDependencies(root),
    resolution,
    runtime: resolveRuntime(resolution, root, forcedTailwindDirectory(options.cwd, options.tailwind)),
  }
}

const MOCKUP_NAME = /^\w[\w.-]*$/

/** The folder of a mockup, refusing any name that would leave `.mockups`. */
export function mockupDirectory(project: MockupProject, name: string): string {
  const mockups = join(project.root, ".mockups")
  const dir = resolve(mockups, name)
  if (!MOCKUP_NAME.test(name) || dirname(dir) !== mockups) {
    throw new EnvironmentError(
      `"${name}" is not a mockup name: start with a letter, digit or "_" and use only those, "." and "-"`,
    )
  }
  return dir
}

export function aliasOf(project: MockupProject, file: string): ProjectAlias | null {
  for (const alias of project.aliases) {
    if (alias.dir === null) continue
    const shown = relative(alias.dir, file)
    if (shown.startsWith("..") || isAbsolute(shown)) continue
    return alias
  }
  return null
}

export function specifierOf(project: MockupProject, file: string): string | null {
  const alias = aliasOf(project, file)
  if (alias === null || alias.dir === null) return null
  const shown = toPosix(relative(alias.dir, file)).replace(/\.(tsx|ts|jsx|js)$/, "")
  return `${alias.specifier}/${shown}`
}

/** The import of a file through the tsconfig's paths, for one outside components.json's aliases (a workspace package's lib). */
export function pathSpecifierOf(paths: TsconfigPaths, file: string): string | null {
  for (const entry of paths.entries) {
    const { pattern, target } = entry
    if (!pattern.endsWith("/*") || !target.endsWith("/*")) continue
    const shown = relative(resolve(entryBase(paths, entry), target.slice(0, -2)), file)
    if (shown.startsWith("..") || isAbsolute(shown)) continue
    return `${pattern.slice(0, -1)}${toPosix(shown).replace(/\.(tsx|ts|jsx|js)$/, "")}`
  }
  return null
}

export function packageDirectoryOf(root: string, specifier: string): string | null {
  return packageDirectory(root, specifier)
}

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".mockups", ".git", "dist", "build", "coverage", ".next"])

function pathRoots(project: MockupProject): string[] {
  const paths = readTsconfigPaths(project.tsconfig)
  const roots = new Set<string>()
  for (const entry of paths.entries) {
    const star = entry.target.indexOf("*")
    const fixed = star === -1 ? entry.target : entry.target.slice(0, star)
    const root = resolve(entryBase(paths, entry), fixed)
    if (existsSync(root)) roots.add(root)
  }
  const imports = project.imports
  for (const { target } of imports === null ? [] : mapAliases(imports.map, SOURCE_CONDITIONS)) {
    const root = resolve(imports?.dir ?? project.root, target)
    if (target.startsWith(".") && existsSync(root)) roots.add(root)
  }
  for (const alias of project.aliases) if (alias.dir !== null) roots.add(alias.dir)
  return [...roots]
}

function sourceFile(path: string): boolean {
  if (!/\.(tsx?|jsx?)$/.test(path)) return false
  if (/\.(test|spec)\./.test(path) || path.endsWith(".d.ts")) return false
  return true
}

function walkSources(root: string, found: Set<string>, depth: number) {
  if (depth > 12 || !existsSync(root)) return
  const stats = statSync(root)
  if (!stats.isDirectory()) {
    if (sourceFile(root)) found.add(root)
    return
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue
    const path = join(root, entry.name)
    if (entry.isDirectory()) walkSources(path, found, depth + 1)
    else if (sourceFile(path)) found.add(path)
  }
}

export function projectSourceFiles(project: MockupProject): string[] {
  const found = new Set<string>()
  for (const root of pathRoots(project)) walkSources(root, found, 0)
  return [...found].toSorted()
}

export function sourceBasenames(files: string[]): Set<string> {
  return new Set(
    files.map(
      (file) =>
        toPosix(file)
          .split("/")
          .at(-1)
          ?.replace(/\.(tsx|ts|jsx|js)$/, "") ?? "",
    ),
  )
}
