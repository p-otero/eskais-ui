import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { ProblemSeverity } from "../app/check-app.ts"
import { isRecord, isString } from "../core/guards.ts"
import {
  ProblemCode,
  type CatalogSet,
  type KeyUse,
  type LocaleCatalog,
  type MachineMark,
  type Problem,
} from "./i18n-check.ts"

/** Folders a project keeps its catalogs in, each with one `<code>.json` per language. */
export const catalogFolders: readonly string[] = ["messages", "locales", "locale", "i18n", "lang", "translations"]

/** Folders no source or catalog of the project is in. */
export const skippedFolders = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".turbo",
  "coverage",
  "public",
])
const localeFile = /^([a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8})*)\.json$/u
const sourceFile = /\.(?:[cm]?[jt]sx?)$/u
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const keyCall = /(?<![\w$])(?:msg|t)\(\s*(["'`])([^"'`$\\\r\n]+)\1/gu

function entries(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

const localeFiles = (dir: string) => entries(dir).filter((entry) => entry.isFile() && localeFile.test(entry.name))

/** Every catalog folder under `root`, a few levels deep, outside dependencies and builds. */
export function findCatalogDirs(root: string, depth = 5): string[] {
  const found: string[] = []
  const walk = (dir: string, level: number) => {
    for (const entry of entries(dir)) {
      if (!entry.isDirectory() || skippedFolders.has(entry.name) || entry.name.startsWith(".")) continue
      const path = join(dir, entry.name)
      if (catalogFolders.includes(entry.name) && localeFiles(path).length > 0) found.push(path)
      else if (level < depth) walk(path, level + 1)
    }
  }
  walk(root, 0)
  return found.toSorted()
}

function flatten(value: unknown, prefix: string, into: Record<string, string>, bad: string[]) {
  if (!isRecord(value)) return
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix === "" ? key : `${prefix}.${key}`
    if (isString(entry)) into[path] = entry
    else if (isRecord(entry)) flatten(entry, path, into, bad)
    else bad.push(path)
  }
}

export function readCatalogJson(file: string): { messages: Record<string, string>; bad: string[] } | Error {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
    if (!isRecord(parsed)) return new Error("its top level isn't an object")
    const messages: Record<string, string> = {}
    const bad: string[] = []
    flatten(parsed, "", messages, bad)
    return { messages, bad }
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error))
  }
}

/** Reads one folder's `<code>.json` files; what can't be read becomes a problem. */
export function readCatalogSet(dir: string, cwd: string, problems: Problem[]): CatalogSet {
  const locales: LocaleCatalog[] = []
  for (const entry of localeFiles(dir).toSorted((a, b) => a.name.localeCompare(b.name))) {
    const file = relative(cwd, join(dir, entry.name)).replaceAll("\\", "/")
    const code = localeFile.exec(entry.name)?.[1] ?? entry.name
    const read = readCatalogJson(join(dir, entry.name))
    if (read instanceof Error) {
      problems.push({
        severity: ProblemSeverity.error,
        code: ProblemCode.invalidCatalog,
        locale: code,
        file,
        message: `${file} can't be read: ${read.message}`,
      })
      continue
    }
    for (const key of read.bad)
      problems.push({
        severity: ProblemSeverity.error,
        code: ProblemCode.invalidCatalog,
        key,
        locale: code,
        file,
        message: `${key} in ${file} isn't a string or a group of messages`,
      })
    const machine = readMachineMarks(dir, code)
    locales.push({ code, file, messages: read.messages, ...(Object.keys(machine).length === 0 ? {} : { machine }) })
  }
  return { dir: relative(cwd, dir).replaceAll("\\", "/") || ".", locales }
}

function lineAt(source: string, index: number) {
  let line = 1
  for (let at = source.indexOf("\n"); at !== -1 && at < index; at = source.indexOf("\n", at + 1)) line += 1
  return line
}

/** The literal keys of `msg("…")` and `t("…")` calls in a source text. */
export function keysIn(source: string, file: string): KeyUse[] {
  return [...source.matchAll(keyCall)].map((match) => ({
    key: match[2] ?? "",
    file,
    line: lineAt(source, match.index),
  }))
}

/** Every `msg`/`t` key in the sources under `dirs`, outside dependencies, builds and tests. */
export function scanKeys(dirs: readonly string[], cwd: string): KeyUse[] {
  const uses: KeyUse[] = []
  const walk = (path: string) => {
    let isDir = false
    try {
      isDir = statSync(path).isDirectory()
    } catch {
      return
    }
    if (!isDir) {
      if (sourceFile.test(path) && !testFile.test(path))
        uses.push(...keysIn(readFileSync(path, "utf8"), relative(cwd, path).replaceAll("\\", "/")))
      return
    }
    for (const entry of entries(path)) {
      if (skippedFolders.has(entry.name) || entry.name.startsWith(".")) continue
      walk(join(path, entry.name))
    }
  }
  for (const dir of dirs) walk(resolve(cwd, dir))
  return uses
}

/** The package's own catalogs, beside `dist` and `src`. */
export function shippedCatalogs(): Map<string, Record<string, string>> {
  const dir = join(import.meta.dirname, "..", "..", "locales")
  const found = new Map<string, Record<string, string>>()
  for (const entry of localeFiles(dir)) {
    const read = readCatalogJson(join(dir, entry.name))
    const code = localeFile.exec(entry.name)?.[1]
    if (code !== undefined && !(read instanceof Error)) found.set(code, read.messages)
  }
  return found
}

/** The sidecar beside `<code>.json` that lists its machine translations until a person reviews them. */
export const machineFile = (dir: string, code: string) => join(dir, `${code}.meta.json`)

/** The keys of `<code>.json` a provider translated and nobody reviewed yet: `<code>.meta.json`'s `machine`. */
export function readMachineMarks(dir: string, code: string): Record<string, MachineMark> {
  const file = machineFile(dir, code)
  if (!existsSync(file)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"))
    const machine = isRecord(parsed) ? parsed.machine : undefined
    if (!isRecord(machine)) return {}
    const marks: Record<string, MachineMark> = {}
    for (const [key, mark] of Object.entries(machine))
      if (isRecord(mark) && isString(mark.source) && isString(mark.provider))
        marks[key] = { source: mark.source, provider: mark.provider }
    return marks
  } catch {
    return {}
  }
}

function indentOf(text: string): string {
  const found = /^\{\r?\n([ \t]+)/u.exec(text)
  return found?.[1] ?? "  "
}

function writeJson(file: string, value: unknown, indent = "  ") {
  writeFileSync(file, `${JSON.stringify(value, null, indent)}\n`)
}

export function writeMachineMarks(dir: string, code: string, marks: Readonly<Record<string, MachineMark>>) {
  const file = machineFile(dir, code)
  const before = existsSync(file) ? readFileSync(file, "utf8") : ""
  let parsed: unknown = {}
  try {
    parsed = before === "" ? {} : JSON.parse(before)
  } catch {
    parsed = {}
  }
  const rest = isRecord(parsed) ? parsed : {}
  const sorted = Object.fromEntries(Object.entries(marks).toSorted(([a], [b]) => a.localeCompare(b)))
  writeJson(file, { ...rest, machine: sorted }, before === "" ? "  " : indentOf(before))
}

function place(into: Record<string, unknown>, path: readonly string[], message: string) {
  const [head, ...rest] = path
  if (head === undefined) return
  if (rest.length === 0) {
    into[head] = message
    return
  }
  const next = into[head]
  if (next === undefined) into[head] = {}
  const group = into[head]
  if (isRecord(group)) place(group, rest, message)
  else into[path.join(".")] = message
}

/**
 * Adds `messages` (dotted keys) to the catalog at `file`, nested in its groups, or flat when its keys are dotted at the
 * top level; it keeps what's there and its indentation. A missing file starts empty.
 */
export function addMessages(file: string, messages: Readonly<Record<string, string>>) {
  const before = existsSync(file) ? readFileSync(file, "utf8") : ""
  const parsed: unknown = before === "" ? {} : JSON.parse(before)
  const catalog = isRecord(parsed) ? parsed : {}
  const flat = Object.keys(catalog).some((key) => key.includes("."))
  for (const [key, message] of Object.entries(messages)) {
    if (flat) catalog[key] = message
    else place(catalog, key.split("."), message)
  }
  writeJson(file, catalog, before === "" ? "  " : indentOf(before))
}
