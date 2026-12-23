import { readFileSync, readdirSync, statSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"

import { AppProblemCode, ProblemSeverity, type AppProblem } from "../app/check-app.ts"
import { skippedFolders } from "./i18n-files.ts"

// Spec: the same calls `eskais/data-through-resource` reports, read from the text: `fetch`, `window.fetch`,
// `globalThis.fetch` or `self.fetch` of "/api…", `${backend}/api…` or a constant holding one, outside route handlers
// and modules that import App SDK, unless the line before disables the rule.
const apiStart = String.raw`(?:["'\x60]\/api(?=[/?#"'\x60])|\x60\$\{[^}\x60]*\}\/api(?=[/?#\x60]))`
const fetchCall = String.raw`(?<![\w$.])(?:(?:window|globalThis|self)\.)?fetch\s*\(\s*`
const literalFetch = new RegExp(`${fetchCall}${apiStart}`, "gu")
const apiConstant = new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*${apiStart}`, "gu")
const appSdkImport = /^\s*import\s+(?!type\b)[^;]*?\bfrom\s+["']@eskais\/app-sdk["']/mu
const routeHandler = /(?:^|\/)(?:app|pages)\/api\//u
const escapeHatch = /disable-next-line[^\n]*\beskais\/data-through-resource\b/u
const sourceFile = /\.(?:[cm]?[jt]sx?)$/u
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const escapeName = (name: string) => name.replaceAll("$", String.raw`\$`)

function lineStarts(source: string) {
  const starts = [0]
  for (let at = source.indexOf("\n"); at !== -1; at = source.indexOf("\n", at + 1)) starts.push(at + 1)
  return starts
}

function lineOf(starts: readonly number[], index: number) {
  let line = 0
  while (line + 1 < starts.length && (starts[line + 1] ?? Infinity) <= index) line += 1
  return line + 1
}

/** The lines of `source` that fetch the app's API by hand. */
export function apiFetchLines(source: string): number[] {
  if (appSdkImport.test(source)) return []
  const starts = lineStarts(source)
  const lines = source.split("\n")
  const indexes = [...source.matchAll(literalFetch)].map((match) => match.index)
  for (const constant of source.matchAll(apiConstant)) {
    const call = new RegExp(`${fetchCall}${escapeName(constant[1] ?? "")}\\b`, "gu")
    indexes.push(...[...source.matchAll(call)].map((match) => match.index))
  }
  const found = indexes.map((index) => lineOf(starts, index)).filter((line) => !escapeHatch.test(lines[line - 2] ?? ""))
  return [...new Set(found)].toSorted((a, b) => a - b)
}

function sources(dirs: readonly string[], cwd: string): string[] {
  const files: string[] = []
  const walk = (path: string) => {
    let isDir = false
    try {
      isDir = statSync(path).isDirectory()
    } catch {
      return
    }
    if (!isDir) {
      if (sourceFile.test(path) && !testFile.test(path)) files.push(path)
      return
    }
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (skippedFolders.has(entry.name) || entry.name.startsWith(".")) continue
      walk(join(path, entry.name))
    }
  }
  for (const dir of dirs) walk(resolve(cwd, dir))
  return files.toSorted()
}

const holdsWords = /\bdefine(?:Values|Words|Settings|Locale)\s*[<(]|(?<![\w$.])translate\(\s*[\w$.]+\s*,\s*["']/u

/** The sources under `dirs` that declare words outside a resource or an action, or a language, or translate any. */
export const wordSources = (dirs: readonly string[], cwd: string): string[] =>
  sources(dirs, cwd).filter((path) => holdsWords.test(readFileSync(path, "utf8")))

const definesRuns = /\bdefine(?:Action|BulkAction|Query)\s*[<(]/u
const relativeImport = /^\s*import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](\.{1,2}\/[^"']+)["']/gmu
const moduleEndings = ["", ".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs", "/index.ts", "/index.tsx", "/index.js"]
const topLevel = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/u

function moduleAt(from: string, specifier: string, known: ReadonlySet<string>): string | undefined {
  const base = resolve(dirname(from), specifier.replace(/\.[cm]?jsx?$/u, ""))
  return moduleEndings.map((ending) => base + ending).find((candidate) => known.has(candidate))
}

// Spec: a fetch function an App SDK module hands to `defineAction`, `defineBulkAction` or `defineQuery` is what the
// action runs or the query reads (stages 0 and 1 of adopting), so its call goes through the app's checks and audit.
function fedToAppSdk(files: readonly string[], texts: ReadonlyMap<string, string>): Map<string, Set<string>> {
  const known = new Set(files)
  const fed = new Map<string, Set<string>>()
  for (const file of files) {
    const text = texts.get(file) ?? ""
    if (!appSdkImport.test(text) || !definesRuns.test(text)) continue
    for (const [, list = "", specifier = ""] of text.matchAll(relativeImport)) {
      const target = moduleAt(file, specifier, known)
      if (target === undefined) continue
      const names = fed.get(target) ?? new Set<string>()
      for (const part of list.split(",")) {
        const name = part
          .trim()
          .replace(/^type\s+/u, "")
          .split(/\s+as\s+/u)[0]
        if (name !== undefined && name !== "") names.add(name)
      }
      fed.set(target, names)
    }
  }
  return fed
}

function declaredAround(lines: readonly string[], line: number): string | undefined {
  for (let at = line - 1; at >= 0; at -= 1) {
    const found = topLevel.exec(lines[at] ?? "")
    if (found) return found[1]
  }
  return undefined
}

/** A problem per hand `fetch` of the app's API in the sources under `dirs`. */
export function rawFetches(dirs: readonly string[], cwd: string): AppProblem[] {
  const files = sources(dirs, cwd)
  const texts = new Map(files.map((path) => [path, readFileSync(path, "utf8")]))
  const fed = fedToAppSdk(files, texts)
  return files.flatMap((path) => {
    const file = relative(cwd, path).replaceAll("\\", "/")
    if (routeHandler.test(file)) return []
    const text = texts.get(path) ?? ""
    const lines = text.split("\n")
    const handed = fed.get(path)
    const flagged = apiFetchLines(text).filter((line) => {
      const name = declaredAround(lines, line)
      return handed === undefined || name === undefined || !handed.has(name)
    })
    return flagged.map((line) => ({
      severity: ProblemSeverity.error,
      code: AppProblemCode.rawFetch,
      file,
      line,
      message: `fetch("/api…") by hand: it skips the resource's session scope, cache, permissions and refreshes`,
      suggestion:
        "read these records through a resource (useResourceList, ResourceTable), and post to one of its endpoints with an action's `request`, or hand the function to an action's `run` or a `defineQuery`'s `read`; a call that isn't records keeps fetch with `// oxlint-disable-next-line eskais/data-through-resource -- <why>`",
    }))
  })
}
