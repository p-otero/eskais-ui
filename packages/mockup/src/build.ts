import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, relative, resolve } from "node:path"
import { createRequire } from "node:module"
import { pathToFileURL, fileURLToPath } from "node:url"

import { agentEntrySource } from "./agent-check"
import { pageProblems, reactDevBanner, viewportProblems, type Problem } from "./checks"
import { engine } from "./engine"
import { matchMap, STYLE_CONDITIONS } from "./package-map"
import { readMockupParts, type Gap, type MockupParts, type ProposedPart, type SdkPart } from "./parts"
import {
  bareName,
  displayPath,
  EnvironmentError,
  installedAbove,
  locatePackage,
  mockupDirectory,
  specifierOf,
  type MockupProject,
} from "./project"
import { prepareRegistry, type InstallEntry, type RegistryCache } from "./registry"
import { stateOutName } from "./states"

export const Scheme = { light: "light", dark: "dark", system: "system" } as const
export type Scheme = (typeof Scheme)[keyof typeof Scheme]

export const isScheme = (value: string): value is Scheme => Object.values<string>(Scheme).includes(value)

export type BuildSettings = {
  name: string
  scheme: Scheme
  cwd: string
  theme?: string | undefined
  out?: string | undefined
  state?: string | undefined
  /** Also writes a page that creates UI SDK's agent bridge before the screen mounts, for validate's agent check. */
  agent?: boolean | undefined
}

export type BuildOutcome = {
  outPath: string
  manifestPath: string
  total: number
  js: number
  css: number
  fonts: number
  problems: Problem[]
  warnings: string[]
  manifest: MockupManifest
  parts: MockupParts
  agentPage?: { path: string } | { error: string }
}

export type MockupManifest = {
  name: string
  date: string
  theme: string | null
  scheme: Scheme
  state: string | null
  hashes: { screen: string | null; fixtures: string | null }
  components: string[]
  install: InstallEntry[]
  proposed: ProposedPart[]
  sdkParts: SdkPart[]
  gaps: Gap[]
  size: { total: number; js: number; css: number; fonts: number }
}

type Resolver = (id: string, base: string) => Promise<string | undefined>

type CompileOptions = {
  base: string
  from: string
  onDependency: (path: string) => void
  shouldRewriteUrls: boolean
  customCssResolver: Resolver
  customJsResolver: Resolver
}

type TailwindCompiler = {
  build(candidates: string[]): string
}

type TailwindModule = {
  compile(css: string, options: CompileOptions): Promise<TailwindCompiler>
  Scanner: new (options: { sources: { base: string; pattern: string; negated: boolean }[] }) => { scan(): string[] }
}

const SIZE_WARNING = 3 * 1024 * 1024

const DATA_URL_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".otf": "font/otf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
}

const FONT_EXTENSIONS = new Set([".woff", ".woff2", ".ttf", ".otf"])

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

// Workaround: Node only names the exports it can detect in a CommonJS entry; the rest are on the default export.
async function importPackage<T>(entry: string, name: string): Promise<T> {
  const module = (await import(pathToFileURL(entry).href)) as Record<string, unknown>
  return (name in module ? module : module["default"]) as T
}

async function loadTailwind(project: MockupProject): Promise<TailwindModule> {
  const node = await importPackage<Pick<TailwindModule, "compile">>(project.runtime.tailwindNode, "compile")
  const oxide = await importPackage<Pick<TailwindModule, "Scanner">>(project.runtime.tailwindOxide, "Scanner")
  return { compile: node.compile, Scanner: oxide.Scanner }
}

function inlineAssets(css: string, base: string): { css: string; fonts: number } {
  let fonts = 0
  const inlined = css.replaceAll(/url\(\s*(["']?)([^)"']+)\1\s*\)/g, (match: string, _quote: string, href: string) => {
    if (href.startsWith("data:") || href.startsWith("#")) return match
    const file = resolve(base, href)
    if (!existsSync(file)) return match
    const bytes = readFileSync(file)
    const extension = extname(file).toLowerCase()
    const type = DATA_URL_TYPES[extension] ?? "application/octet-stream"
    const url = `url("data:${type};base64,${bytes.toString("base64")}")`
    if (FONT_EXTENSIONS.has(extension)) fonts += url.length
    return url
  })
  return { css: inlined, fonts }
}

function isFile(path: string): boolean {
  return existsSync(path) && statSync(path).isFile()
}

function exportsMap(exported: unknown): unknown {
  const keyed =
    typeof exported === "object" &&
    exported !== null &&
    !Array.isArray(exported) &&
    Object.keys(exported).some((key) => key.startsWith("."))
  return keyed ? exported : { ".": exported }
}

/**
 * A stylesheet the project's stylesheet imports from a package its own folder doesn't install, as in a workspace
 * where only an app depends on tailwindcss: found in the workspace, through the package's style export.
 */
export function workspaceStylesheet(project: MockupProject, id: string, base: string): string | undefined {
  const name = bareName(id)
  if (name === null || installedAbove(base, name)) return undefined
  const dir =
    (name === "tailwindcss" ? project.runtime.tailwindPackage : null) ??
    locatePackage(project.resolution, name)?.dir ??
    null
  return dir === null ? undefined : packageStylesheet(dir, id, name)
}

/** The stylesheet a package exports for an import of it, by its style condition, `style` field or file path. */
export function packageStylesheet(dir: string, id: string, name: string): string | undefined {
  const packageJson = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
    exports?: unknown
    style?: unknown
  }
  const subpath = `.${id.slice(name.length)}`
  const exported = matchMap(exportsMap(packageJson.exports), subpath, STYLE_CONDITIONS)
  const style = typeof packageJson.style === "string" ? packageJson.style : "index.css"
  const fallback = subpath === "." ? style : subpath
  for (const candidate of exported === null ? [fallback] : [exported, fallback]) {
    for (const file of [join(dir, candidate), join(dir, `${candidate}.css`)]) {
      if (file.endsWith(".css") && isFile(file)) return file
    }
  }
  return undefined
}

/** A plugin or config module (`@plugin "@tailwindcss/typography"`) from the workspace, likewise. */
export function workspaceModule(project: MockupProject, id: string, base: string): string | undefined {
  const name = bareName(id)
  if (name === null || installedAbove(base, name)) return undefined
  const located = locatePackage(project.resolution, name)
  if (located === null) return undefined
  try {
    return createRequire(join(located.from, "package.json")).resolve(id)
  } catch {
    return undefined
  }
}

async function compileCss(
  project: MockupProject,
  files: string[],
  added: string,
): Promise<{ css: string; fonts: number }> {
  const tailwind = await loadTailwind(project)
  const from = project.css
  const compiler = await tailwind.compile(`${readFileSync(from, "utf8")}\n${added}`, {
    base: dirname(from),
    from,
    onDependency: () => {},
    shouldRewriteUrls: true,
    customCssResolver: async (id, base) => workspaceStylesheet(project, id, base),
    customJsResolver: async (id, base) => workspaceModule(project, id, base),
  })
  const sources = files.map((file) => ({ base: dirname(file), pattern: basename(file), negated: false }))
  const candidates = new tailwind.Scanner({ sources }).scan()
  return inlineAssets(compiler.build(candidates), dirname(from))
}

export function entrySource(hasWrapper: boolean, state?: string): string {
  const screen = state === undefined ? `<Screen />` : `<Screen {...states[${JSON.stringify(state)}]} />`
  return [
    `import { createRoot } from "react-dom/client"`,
    `import Screen from "./screen"`,
    ...(state === undefined ? [] : [`import { states } from "./fixtures"`]),
    ...(hasWrapper ? [`import Wrapper from "../wrapper"`] : []),
    ``,
    `const root = document.getElementById("root")`,
    `if (root === null) throw new Error("the mockup page has no #root element")`,
    hasWrapper ? `createRoot(root).render(<Wrapper>${screen}</Wrapper>)` : `createRoot(root).render(${screen})`,
    ``,
  ].join("\n")
}

function writeEntry(mockup: string, state: string | undefined, agent = false): string {
  const entry = join(mockup, agent ? ".agent-entry.tsx" : ".entry.tsx")
  const hasWrapper = existsSync(join(dirname(mockup), "wrapper.tsx"))
  writeFileSync(entry, agent ? agentEntrySource(hasWrapper, state) : entrySource(hasWrapper, state))
  return entry
}

function inlineScript(js: string): string {
  return js.replaceAll(/<\/script/gi, "<\\/script")
}

// Workaround: a framework's component reads process.env (next/link), which its own build would have replaced.
function withProcess(js: string): string {
  return js.includes("process.env") ? `globalThis.process??={env:{}};${js}` : js
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;")
}

function htmlAttributes(settings: BuildSettings): string {
  const attributes = [`data-color-scheme="${settings.scheme}"`]
  if (settings.theme !== undefined) attributes.unshift(`data-theme="${escapeAttribute(settings.theme)}"`)
  if (settings.scheme !== Scheme.system) attributes.push(`class="${settings.scheme}"`)
  return attributes.join(" ")
}

function assemble(settings: BuildSettings, css: string, js: string): string {
  const template = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "template.html"), "utf8")
  return template
    .replace("data-mockup-attributes", () => htmlAttributes(settings))
    .replace("{{title}}", () => escapeAttribute(settings.name))
    .replace("<!--mockup-style-->", () => `<style>${css}</style>`)
    .replace("<!--mockup-script-->", () => `<script type="module">${inlineScript(withProcess(js))}</script>`)
}

async function buildAgentPage(
  project: MockupProject,
  settings: BuildSettings,
  cache: RegistryCache[],
  css: string,
  outPath: string,
): Promise<{ path: string } | { error: string }> {
  const mockup = mockupDirectory(project, settings.name)
  const entry = writeEntry(mockup, settings.state, true)
  try {
    const built = await engine().bundle(project, entry, cache)
    const path = join(mockup, `.agent-${basename(outPath)}`)
    writeFileSync(path, assemble(settings, css, built.js))
    return { path }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  } finally {
    rmSync(entry, { force: true })
  }
}

function hashFile(path: string): string | null {
  return existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 16) : null
}

function projectComponents(project: MockupProject, files: string[], mockup: string): string[] {
  const root = resolve(project.root)
  const owned = (file: string) => {
    const shown = relative(root, file)
    return !shown.startsWith("..") && !file.startsWith(mockup)
  }
  return [
    ...new Set(
      files
        .filter((file) => owned(file) && !/[\\/]node_modules[\\/]/.test(file))
        .map((file) => specifierOf(project, file))
        .filter((specifier): specifier is string => specifier !== null),
    ),
  ].toSorted()
}

function manifest(
  project: MockupProject,
  settings: BuildSettings,
  files: string[],
  sizes: { total: number; js: number; css: number; fonts: number },
  parts: { proposed: ProposedPart[]; sdkParts: SdkPart[]; gaps: Gap[] },
  install: InstallEntry[],
): MockupManifest {
  const mockup = mockupDirectory(project, settings.name)
  return {
    name: settings.name,
    date: new Date().toISOString(),
    theme: settings.theme ?? null,
    scheme: settings.scheme,
    state: settings.state ?? null,
    hashes: {
      screen: hashFile(join(mockup, "screen.tsx")),
      fixtures: hashFile(join(mockup, "fixtures.ts")),
    },
    components: projectComponents(project, files, mockup),
    install,
    proposed: parts.proposed,
    sdkParts: parts.sdkParts,
    gaps: parts.gaps,
    size: { total: sizes.total, js: sizes.js, css: sizes.css, fonts: sizes.fonts },
  }
}

export function mockupSourceFiles(mockup: string): string[] {
  const found: string[] = []
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        visit(path)
        continue
      }
      if (/\.(ts|tsx)$/.test(entry.name)) found.push(path)
    }
  }
  if (existsSync(mockup)) visit(mockup)
  return found.toSorted()
}

/** The theme segment of a page's name: a theme such as compact, or else the colour scheme. */
export function pageTheme(settings: Pick<BuildSettings, "theme" | "scheme">): string {
  return settings.theme ?? settings.scheme
}

function ownFiles(mockup: string): string[] {
  const wrapper = join(dirname(mockup), "wrapper.tsx")
  return [...mockupSourceFiles(mockup), ...(existsSync(wrapper) ? [wrapper] : [])]
}

export async function buildMockup(project: MockupProject, settings: BuildSettings): Promise<BuildOutcome> {
  const mockup = mockupDirectory(project, settings.name)
  const screen = join(mockup, "screen.tsx")
  if (!existsSync(screen)) {
    throw new EnvironmentError(`no mockup named ${settings.name}: ${displayPath(screen, settings.cwd)} does not exist`)
  }
  mkdirSync(dirname(mockup), { recursive: true })
  writeFileSync(join(project.root, ".mockups", ".gitignore"), "*\n")

  const parts = await readMockupParts(project, mockup, settings.cwd)
  const registry = await prepareRegistry(project, mockup, mockupSourceFiles(mockup))

  const entry = writeEntry(mockup, settings.state)
  let built: { js: string; files: string[] }
  try {
    built = await engine().bundle(project, entry, registry.cache)
  } finally {
    rmSync(entry, { force: true })
  }
  const { files } = built
  const { css, fonts } = await compileCss(project, files, registry.css)
  const page = assemble(settings, css, built.js)

  const outPath =
    settings.out === undefined
      ? join(mockup, settings.state === undefined ? "out.html" : stateOutName(settings.state, pageTheme(settings)))
      : resolve(settings.cwd, settings.out)
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, page)

  const sizes = {
    total: Buffer.byteLength(page),
    js: Buffer.byteLength(built.js),
    css: Buffer.byteLength(css),
    fonts,
  }
  const problems = [
    ...pageProblems(page).map((message) => ({
      file: displayPath(outPath, settings.cwd),
      line: 1,
      column: 1,
      rule: "page",
      message,
    })),
    ...ownFiles(mockup).flatMap((file) =>
      viewportProblems(displayPath(file, settings.cwd), readFileSync(file, "utf8")),
    ),
  ]
  const outcome: BuildOutcome = {
    outPath,
    manifestPath: join(mockup, "manifest.json"),
    ...sizes,
    problems,
    warnings: [],
    manifest: manifest(project, settings, files, sizes, parts, registry.install),
    parts,
  }
  const banner = reactDevBanner(built.js)
  if (banner !== undefined) {
    outcome.problems.push({
      file: displayPath(outPath, settings.cwd),
      line: 1,
      column: 1,
      rule: "page",
      message: `bundles the React development build (${banner})`,
    })
  }
  if (outcome.total > SIZE_WARNING) {
    outcome.warnings.push(
      `${displayPath(outPath, settings.cwd)} is ${formatSize(outcome.total)}: the first paint may stall`,
    )
  }
  if (settings.agent === true) outcome.agentPage = await buildAgentPage(project, settings, registry.cache, css, outPath)
  writeFileSync(outcome.manifestPath, `${JSON.stringify(outcome.manifest, null, 2)}\n`)
  return outcome
}

export function summary(outcome: BuildOutcome, cwd: string): string {
  const split = `(${formatSize(outcome.js)} js, ${formatSize(outcome.css)} css with ${formatSize(outcome.fonts)} of fonts)`
  return `${displayPath(outcome.outPath, cwd)}  ${formatSize(outcome.total)} ${split}`
}
