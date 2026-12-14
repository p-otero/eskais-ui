import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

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

/** A problem per hand `fetch` of the app's API in the sources under `dirs`. */
export function rawFetches(dirs: readonly string[], cwd: string): AppProblem[] {
  return sources(dirs, cwd).flatMap((path) => {
    const file = relative(cwd, path).replaceAll("\\", "/")
    if (routeHandler.test(file)) return []
    return apiFetchLines(readFileSync(path, "utf8")).map((line) => ({
      severity: ProblemSeverity.error,
      code: AppProblemCode.rawFetch,
      file,
      line,
      message: `fetch("/api…") by hand: it skips the resource's session scope, cache, permissions and refreshes`,
      suggestion:
        "read these records through a resource (useResourceList, ResourceTable), and post to one of its endpoints with an action's `request`; a call that isn't records keeps fetch with `// oxlint-disable-next-line eskais/data-through-resource -- <why>`",
    }))
  })
}
