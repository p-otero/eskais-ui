import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import {
  displayPath,
  matchPaths,
  type MockupProject,
  packageDirectoryOf,
  projectSourceFiles,
  readTsconfigPaths,
  sourceFileAt,
  toPosix,
} from "./project"

const APP_SDK = "@eskais/app-sdk"
const PROVIDER_COMPONENTS = ["DataLayer", "Appearance"]
const IMPORT_SPECIFIERS = /\bfrom\s+["']([^"']+)["']/g
const PROVIDER_MODULE = /provider/i
const APP_SDK_ROOT_IMPORT = /\bfrom\s+["']@eskais\/app-sdk["']/
const DEFINE_RESOURCE_IMPORT = /import\s*\{[^}]*\bdefineResource\b[^}]*\}\s*from\s*["']@eskais\/app-sdk["']/
const RESOURCE_DECLARATION = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)(?:\s*:[^=]+)?\s*=\s*defineResource\s*[<(]/g
const RESOURCE_CALL = /\bdefineResource\s*[<(]/g
const API_PATH_START = String.raw`(?:["'\`]\/api\b|\`\$\{[^}\`]*\}\/api\b)`
const RAW_API_FETCH = new RegExp(String.raw`\bfetch\s*\(\s*${API_PATH_START}`)
const API_PATH_CONSTANT = new RegExp(String.raw`\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*${API_PATH_START}`, "g")
const OWN_QUERY_CLIENT = /\bnew\s+QueryClient\s*\(/
const DATA_CLIENT_FACTORY = /\bfunction\s+createDataClient\b|\bcreateDataClient\s*=/
const ROUTE_HANDLER = /(?:^|\/)(?:app|pages)\/api\//

export type AppSdkState = {
  version: string | null
  resourceCount: number
  resources: string[]
  resourceFiles: string[]
  dataLayer: string[]
  rawFetches: string[]
  queryClients: string[]
}

function fetchesTheApi(source: string): boolean {
  if (RAW_API_FETCH.test(source)) return true
  return [...source.matchAll(API_PATH_CONSTANT)].some((match) =>
    new RegExp(String.raw`\bfetch\s*\(\s*${(match[1] ?? "").replaceAll("$", String.raw`\$`)}\b`).test(source),
  )
}

function read(file: string): string {
  return readFileSync(file, "utf8")
}

function resolveImport(project: MockupProject, from: string, specifier: string): string | null {
  if (specifier.startsWith(".")) return sourceFileAt(resolve(dirname(from), specifier)) ?? null
  if (!existsSync(project.tsconfig)) return null
  for (const path of matchPaths(readTsconfigPaths(project.tsconfig), specifier)) {
    const file = sourceFileAt(path)
    if (file !== undefined) return file
  }
  return null
}

/** The entry and the provider modules it imports (`./providers`, `@/components/providers`), two levels deep. */
export function providerSources(project: MockupProject): string[] {
  if (project.entry === null) return []
  const seen = new Set<string>()
  const visit = (file: string, depth: number) => {
    if (seen.has(file) || depth > 2) return
    seen.add(file)
    for (const match of read(file).matchAll(IMPORT_SPECIFIERS)) {
      const specifier = match[1] ?? ""
      if (!PROVIDER_MODULE.test(specifier.split("/").at(-1) ?? "")) continue
      const target = resolveImport(project, file, specifier)
      if (target !== null) visit(target, depth + 1)
    }
  }
  visit(project.entry, 0)
  return [...seen]
}

export function providerNames(project: MockupProject): string[] {
  const names = new Set<string>()
  for (const file of providerSources(project)) {
    const source = read(file)
    for (const match of source.matchAll(/\b([A-Z]\w*Provider)\b/g)) names.add(match[1] ?? "")
    for (const name of PROVIDER_COMPONENTS) if (new RegExp(`<${name}\\b`).test(source)) names.add(name)
  }
  return [...names].filter((name) => name !== "").toSorted()
}

function installedVersion(project: MockupProject): string | null {
  if (!project.dependencies.has(APP_SDK)) return null
  const dir = packageDirectoryOf(project.root, APP_SDK)
  const manifest = dir === null ? null : join(dir, "package.json")
  if (manifest === null || !existsSync(manifest)) return "declared"
  const parsed: unknown = JSON.parse(read(manifest))
  const version = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "version") : undefined
  return typeof version === "string" ? version : "declared"
}

export function appSdkState(project: MockupProject, cwd: string): AppSdkState {
  let resourceCount = 0
  const resources: string[] = []
  const resourceFiles: string[] = []
  const dataLayer: string[] = []
  const rawFetches: string[] = []
  const queryClients: string[] = []
  for (const file of projectSourceFiles(project)) {
    const source = read(file)
    const shown = displayPath(file, cwd)
    if (DEFINE_RESOURCE_IMPORT.test(source)) {
      const declared = [...source.matchAll(RESOURCE_DECLARATION)].map((match) => match[1] ?? "")
      const calls = [...source.matchAll(RESOURCE_CALL)].length
      resourceCount += calls
      if (calls > 0) resourceFiles.push(shown)
      resources.push(...declared.filter((name) => name !== ""))
    }
    if (/<DataLayer\b/.test(source)) dataLayer.push(shown)
    if (fetchesTheApi(source) && !APP_SDK_ROOT_IMPORT.test(source) && !ROUTE_HANDLER.test(toPosix(file))) {
      rawFetches.push(shown)
    }
    if (OWN_QUERY_CLIENT.test(source) && !DATA_CLIENT_FACTORY.test(source)) queryClients.push(shown)
  }
  return {
    version: installedVersion(project),
    resourceCount,
    resources,
    resourceFiles,
    dataLayer,
    rawFetches,
    queryClients,
  }
}

/** What to do before a screen over data is done; nothing in a project without App SDK, where none of it applies. */
export function appSdkWarnings(state: AppSdkState): string[] {
  const warnings: string[] = []
  if (state.version === null) return warnings
  if (state.resourceCount === 0) {
    warnings.push(
      "App SDK is installed but no resource is defined: define one with defineResource before you build or report a screen over data",
    )
  }
  if (state.dataLayer.length === 0) {
    warnings.push("App SDK is installed but no DataLayer wraps the app: resources and nav blocks read it")
  }
  if (state.rawFetches.length > 0) {
    warnings.push(
      `raw fetch("/api…") outside a resource in ${state.rawFetches.join(", ")}: in a component, a server component or a page, read these records through an App SDK resource (resourcePage and navPage fetch the first page on the server as the person; eskais-app-sdk skill)`,
    )
  }
  if (state.queryClients.length > 0) {
    warnings.push(
      `a QueryClient of its own in ${state.queryClients.join(", ")}: pass DataLayer client={createDataClient()} once, so resources and blocks share one cache`,
    )
  }
  return warnings
}

export function appSdkLines(state: AppSdkState): string[] {
  if (state.version === null) return ["app-sdk none"]
  const names = state.resources.length > 0 ? ` (${state.resources.join(", ")})` : ""
  const resources = `${String(state.resourceCount)}${names}`
  const dataLayer = state.dataLayer.length > 0 ? state.dataLayer.join(", ") : "none"
  return [`app-sdk ${state.version}  resources ${resources}  data-layer ${dataLayer}`]
}
