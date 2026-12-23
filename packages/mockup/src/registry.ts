import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"

import { importsOf, reexportsOf } from "./checks"
import { itemStylesheet, resolveIcons } from "./registry-css"
import {
  RegistrySources,
  splitAddress,
  type FoundItem,
  type RegistryItem,
  type RegistrySource,
} from "./registry-sources"
import {
  bareName,
  checkTsconfig,
  installedAbove,
  locatePackage,
  type LocatedPackage,
  declaredPackages,
  displayPath,
  EnvironmentError,
  matchPaths,
  pathSpecifierOf,
  projectSourceFiles,
  readTsconfigPaths,
  sourceBasenames,
  sourceFileAt,
  specifierOf,
  toPosix,
  type MockupProject,
} from "./project"
import { shadcnVersion } from "./version"

export type { RegistryItem, RegistryItemFile, RegistrySource } from "./registry-sources"

export type InstallEntry = {
  item: string
  command: string
}

/** Where an import starting with prefix finds the fetched files: "@registry/" or one namespace's "@registry/@acme/". */
export type RegistryCache = {
  prefix: string
  dir: string
}

type RegistryLoad = {
  sources: RegistrySources
  items: Map<string, FoundItem>
}

export type PreparedRegistry = {
  install: InstallEntry[]
  cache: RegistryCache[]
  css: string
}

export const REGISTRY_PREFIX = "@registry/"

const SOURCE_FILE = /\.(tsx|ts)$/

function sourceBase(path: string): string {
  return basename(path).replace(/\.(tsx|ts)$/, "")
}

/** The file of "@registry/badge" or "@registry/@acme/badge" among the fetched ones, the longest prefix first. */
export function cachedFile(cache: RegistryCache[], specifier: string): string | undefined {
  return cache
    .filter(({ prefix }) => specifier.startsWith(prefix))
    .toSorted((left, right) => right.prefix.length - left.prefix.length)
    .flatMap(({ prefix, dir }) => {
      const path = join(dir, specifier.slice(prefix.length))
      return [`${path}.tsx`, `${path}.ts`]
    })
    .find((path) => sourceFileAt(path) !== undefined)
}

export function missingCachedFile(specifier: string): string {
  return `${specifier} is not in the registry cache; inspect --registry lists the item names`
}

function shipsFiles(item: RegistryItem): boolean {
  return (item.files ?? []).some((file) => typeof file.content === "string")
}

async function ensureItem(
  load: RegistryLoad,
  found: FoundItem,
  installed: Set<string>,
  visiting: Set<string>,
): Promise<void> {
  if (load.items.has(found.address) || visiting.has(found.address) || !shipsFiles(found.item)) return
  visiting.add(found.address)
  for (const dependency of found.item.registryDependencies ?? []) {
    const name =
      splitAddress(dependency)
        .name.replace(/\.json$/, "")
        .split("/")
        .at(-1) ?? dependency
    if (installed.has(name)) continue
    // oxlint-disable-next-line no-await-in-loop -- the recursion shares one cache and visiting set
    await ensureItem(load, await load.sources.findDependency(dependency, found.source), installed, visiting)
  }
  visiting.delete(found.address)
  load.items.set(found.address, found)
}

export type ShippedFile = {
  item: string
  path: string
  content: string
  dir: string
}

/**
 * `shadcn add` overwrites a file that two items ship, so the cache accepts it when every
 * copy is byte-identical. Line endings are not normalised: shadcn writes a CRLF copy as is.
 */
export function shippedFiles(items: Iterable<{ item: RegistryItem; dir: string }>): Map<string, ShippedFile> {
  const shipped = new Map<string, ShippedFile>()
  for (const { item, dir } of items) {
    for (const file of item.files ?? []) {
      if (typeof file.content !== "string") continue
      const base = sourceBase(file.path)
      const first = shipped.get(base)
      if (first === undefined) {
        shipped.set(base, { item: item.name, path: file.path, content: file.content, dir })
        continue
      }
      if (first.content !== file.content || basename(first.path) !== basename(file.path)) {
        throw new EnvironmentError(
          `the items ${first.item} and ${item.name} both ship ${base} (${first.path} and ${file.path}) with different contents; install one of them, or a registry version where they share it`,
        )
      }
    }
  }
  return shipped
}

function writeFiles(project: MockupProject, load: RegistryLoad): Map<string, string> {
  const shipped = shippedFiles([...load.items.values()].map(({ item, source }) => ({ item, dir: source.dir })))
  const files = new Map<string, string>()
  for (const [base, file] of shipped) {
    const target = join(file.dir, "files", basename(file.path))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, resolveIcons(file.content, project.iconLibrary))
    files.set(base, target)
  }
  return files
}

function rewriteCachedImports(
  project: MockupProject,
  files: Map<string, string>,
  installed: Map<string, string | null>,
) {
  const paths = readTsconfigPaths(project.tsconfig)
  for (const file of files.values()) {
    const source = readFileSync(file, "utf8")
    const rewritten = source.replaceAll(/(["'])(@\/[^"'\n]+)\1/g, (match: string, quote: string, path: string) => {
      const base = basename(path).replace(/\.(tsx|ts)$/, "")
      if (base === "") return match
      const own = installed.get(base)
      if (own !== undefined) {
        const resolves = matchPaths(paths, path).some((candidate) => sourceFileAt(candidate) !== undefined)
        return resolves || own === null ? match : `${quote}${own}${quote}`
      }
      const target = files.get(base)
      if (target === undefined) return match
      const shown = toPosix(relative(dirname(file), target)).replace(/\.(tsx|ts)$/, "")
      return `${quote}${shown.startsWith(".") ? shown : `./${shown}`}${quote}`
    })
    if (rewritten !== source) writeFileSync(file, rewritten)
  }
}

function installedSpecifiers(project: MockupProject, files: string[]): Map<string, string | null> {
  const paths = readTsconfigPaths(project.tsconfig)
  const found = new Map<string, string | null>()
  for (const file of files) {
    const base = basename(file).replace(/\.(tsx|ts|jsx|js)$/, "")
    if (!found.has(base) || found.get(base) === null) {
      found.set(base, specifierOf(project, file) ?? pathSpecifierOf(paths, file))
    }
  }
  return found
}

function packageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const [scope = "", rest = ""] = specifier.split("/")
    return `${scope}/${rest.split("@")[0] ?? ""}`
  }
  return specifier.split("@")[0] ?? specifier
}

function missingDependencies(project: MockupProject, load: RegistryLoad): string[] {
  const declared = declaredPackages(project)
  const missing = new Set<string>()
  for (const { item } of load.items.values()) {
    for (const dependency of item.dependencies ?? []) {
      const name = packageName(dependency)
      if (!declared.has(name)) missing.add(name)
    }
  }
  return [...missing].toSorted()
}

function relativeFrom(from: string, path: string): string {
  const shown = toPosix(relative(from, path))
  return shown.startsWith(".") ? shown : `./${shown}`
}

function modulesOf(source: string, file: string) {
  return [...importsOf(source, file), ...reexportsOf(source, file)]
}

export function mockupTsconfigPath(mockup: string): string {
  return join(mockup, "tsconfig.json")
}

// Spec: what a fetched file imports may be installed for a sibling package only, where TypeScript doesn't look.
function siblingPackages(project: MockupProject, files: Iterable<string>): LocatedPackage[] {
  const names = new Set(
    [...files].flatMap((file) =>
      modulesOf(readFileSync(file, "utf8"), file)
        .map(({ specifier }) => bareName(specifier))
        .filter((name) => name !== null),
    ),
  )
  return [...names]
    .filter((name) => !installedAbove(project.root, name))
    .map((name) => locatePackage(project.resolution, name))
    .filter((located) => located !== null)
}

function writeMockupTsconfig(
  project: MockupProject,
  mockup: string,
  cache: RegistryCache[],
  siblings: LocatedPackage[] = [],
) {
  const target = mockupTsconfigPath(mockup)
  if (cache.length === 0) {
    rmSync(target, { force: true })
    return
  }
  const paths = readTsconfigPaths(project.tsconfig)
  const from = dirname(target)
  const mapped: Record<string, string[]> = {}
  const add = (pattern: string, path: string) => {
    mapped[pattern] ??= []
    mapped[pattern]?.push(relativeFrom(from, path))
  }
  for (const entry of paths.entries) add(entry.pattern, resolve(entry.base ?? paths.base, entry.target))
  for (const { name, dir } of siblings) {
    add(name, dir)
    add(`${name}/*`, join(dir, "*"))
  }
  for (const { prefix, dir } of cache) add(`${prefix}*`, join(dir, "*"))
  const document = {
    extends: relativeFrom(from, checkTsconfig(project.tsconfig)),
    compilerOptions: { paths: mapped },
  }
  writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`)
}

function registryCache(found: FoundItem[]): RegistryCache[] {
  const sources = new Map(found.map(({ source }) => [source.key, join(source.dir, "files")]))
  const shared = [...new Set(sources.values())].toSorted().map((dir) => ({ prefix: REGISTRY_PREFIX, dir }))
  const namespaced = [...sources]
    .filter(([key]) => key.startsWith("@"))
    .map(([key, dir]) => ({ prefix: `${REGISTRY_PREFIX}${key}/`, dir }))
  return [...shared, ...namespaced]
}

function installAddress({ address }: FoundItem): string {
  return address.startsWith("@shadcn/") ? address.slice("@shadcn/".length) : address
}

export async function prepareRegistry(
  project: MockupProject,
  mockup: string,
  files: string[],
): Promise<PreparedRegistry> {
  const wanted = new Set(
    files.flatMap((file) =>
      modulesOf(readFileSync(file, "utf8"), file)
        .map(({ specifier }) => specifier)
        .filter((specifier) => specifier.startsWith(REGISTRY_PREFIX))
        .map((specifier) => specifier.slice(REGISTRY_PREFIX.length)),
    ),
  )
  if (wanted.size === 0) {
    writeMockupTsconfig(project, mockup, [])
    return { install: [], cache: [], css: "" }
  }
  const load: RegistryLoad = { sources: new RegistrySources(project), items: new Map() }
  const ownFiles = projectSourceFiles(project)
  const installed = sourceBasenames(ownFiles)
  for (const address of [...wanted].toSorted()) {
    // oxlint-disable-next-line no-await-in-loop -- each fetch fills the same cache and dependency chain
    await ensureItem(load, await load.sources.find(address), installed, new Set())
  }
  const found = [...load.items.values()]
  const cachedFiles = writeFiles(project, load)
  rewriteCachedImports(project, cachedFiles, installedSpecifiers(project, ownFiles))
  const missing = missingDependencies(project, load)
  if (missing.length > 0) {
    throw new EnvironmentError(
      `the fetched registry items need npm packages the project does not declare: ${missing.join(", ")}\ninstall them in ${project.root} (bun add ${missing.join(" ")} or npm install ${missing.join(" ")}) and build again`,
    )
  }
  const install = found
    .map((entry) => ({
      item: entry.item.name,
      command: `npx shadcn@${shadcnVersion} add ${installAddress(entry)}`,
    }))
    .toSorted((left, right) => left.item.localeCompare(right.item))
  const cache = registryCache(found)
  writeMockupTsconfig(project, mockup, cache, siblingPackages(project, cachedFiles.values()))
  return { install, cache, css: found.map(({ item }) => itemStylesheet(item)).join("") }
}

function componentItem(item: RegistryItem): boolean {
  if (item.type === "registry:example" || item.type === "registry:internal") return false
  return (item.files ?? []).some((file) => SOURCE_FILE.test(file.path))
}

function installedItem(item: RegistryItem, basenames: Set<string>): boolean {
  const shipped = (item.files ?? []).filter((file) => SOURCE_FILE.test(file.path))
  return shipped.every((file) => basenames.has(basename(file.path).replace(SOURCE_FILE, "")))
}

function oneLine(description: string | undefined): string {
  if (description === undefined) return ""
  const text = description.replaceAll(/\s+/g, " ").trim()
  const sentence = /^(.+?[.!?])(\s|$)/.exec(text)?.[1] ?? text
  return sentence.length > 110 ? `${sentence.slice(0, 109)}…` : sentence
}

type RegistryListing = { source: RegistrySource; items: RegistryItem[]; total: number }

export async function registryMissing(project: MockupProject, namespaces: string[] = []): Promise<RegistryListing[]> {
  const sources = new RegistrySources(project)
  for (const namespace of namespaces) {
    if (sources.has(namespace)) continue
    throw new EnvironmentError(`inspect --registry takes namespaces of components.json or @shadcn, not "${namespace}"`)
  }
  const loaded = await Promise.all(
    (namespaces.length === 0 ? sources.configured : namespaces).map((key) => sources.load(key)),
  )
  if (loaded.every(({ index }) => index === null)) {
    throw new EnvironmentError(loaded.map(({ key, indexError }) => `${key}: ${indexError ?? "no index"}`).join("\n"))
  }
  const basenames = sourceBasenames(projectSourceFiles(project))
  return loaded.map((source) => {
    const components = (source.index?.items ?? []).filter(componentItem)
    return {
      source,
      total: components.length,
      items: components
        .filter((item) => !installedItem(item, basenames))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    }
  })
}

export async function registryListText(
  project: MockupProject,
  cwd: string,
  namespaces: string[] = [],
): Promise<string> {
  const missing = await registryMissing(project, namespaces)
  const lines: string[] = []
  for (const { source, items, total } of missing) {
    if (source.index === null) {
      lines.push(`${source.key} ${source.ref}  no index (${source.indexError ?? "unknown"}); import its items by name`)
      continue
    }
    lines.push(
      `${source.key} ${source.ref}  ${items.length} of ${total} component items not installed  (${displayPath(source.dir, cwd)})`,
    )
    for (const item of items) lines.push(`  ${item.name.padEnd(24)} ${oneLine(item.description)}`.trimEnd())
  }
  return lines.join("\n")
}

export async function registryListJson(project: MockupProject, cwd: string, namespaces: string[] = []) {
  const missing = await registryMissing(project, namespaces)
  return missing.map(({ source, items, total }) => ({
    registry: source.key,
    ref: source.ref,
    cache: displayPath(source.dir, cwd),
    total,
    items: items.map((item) => ({
      name: item.name,
      type: item.type ?? null,
      description: oneLine(item.description),
    })),
  }))
}
