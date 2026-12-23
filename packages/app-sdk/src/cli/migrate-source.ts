/** A place in a file the migration couldn't rewrite, and what to do there by hand. */
export type MigrationNote = {
  line: number
  message: string
  /** It's converted, and does something it didn't: nothing is left to write. */
  review?: true
  /** Whoever read it answered in place that it stays as it is. */
  kept?: true
}

/** A replacement of `source.slice(start, end)`. */
export type Edit = { start: number; end: number; text: string }

export type ImportedName = { name: string; alias: string; type: boolean }

type ImportSpecifiers = { entry: string; type: boolean; names: ImportedName[] }

export type ImportDeclaration = ImportSpecifiers & { start: number; end: number }

export const rootEntry = "@eskais/app-sdk"
const importPattern = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])(@eskais\/app-sdk(?:\/[\w/-]+)?)\3;?/gu
const specifierPattern = /^(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$/u

/** The source with every string, template and comment blanked to spaces, so a search reads code only. */
export function codeOnly(source: string): string {
  const out = source.split("")
  let at = 0
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) if (out[index] !== "\n") out[index] = " "
  }
  while (at < source.length) {
    const char = source[at]
    if (source.startsWith("//", at)) {
      const end = source.indexOf("\n", at)
      const stop = end === -1 ? source.length : end
      blank(at, stop)
      at = stop
    } else if (source.startsWith("/*", at)) {
      const end = source.indexOf("*/", at + 2)
      const stop = end === -1 ? source.length : end + 2
      blank(at, stop)
      at = stop
    } else if (char === '"' || char === "'" || char === "`") {
      let end = at + 1
      while (end < source.length && source[end] !== char) end += source[end] === "\\" ? 2 : 1
      blank(at + 1, end)
      at = end + 1
    } else at += 1
  }
  return out.join("")
}

export function lineAt(source: string, index: number): number {
  let line = 1
  for (let at = source.indexOf("\n"); at !== -1 && at < index; at = source.indexOf("\n", at + 1)) line += 1
  return line
}

/** The index of the bracket that closes the one at `open`, in code blanked by `codeOnly`. */
export function closing(code: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" }
  const stack: string[] = []
  for (let at = open; at < code.length; at += 1) {
    const char = code[at] ?? ""
    const closer = pairs[char]
    if (closer !== undefined) stack.push(closer)
    else if (char === stack.at(-1)) {
      stack.pop()
      if (stack.length === 0) return at
    }
  }
  return -1
}

/** The top-level arguments of the call whose `(` is at `open`. */
export function argumentsAt(source: string, code: string, open: number): { args: string[]; end: number } | undefined {
  const end = closing(code, open)
  if (end === -1) return undefined
  const args: string[] = []
  let from = open + 1
  let depth = 0
  for (let at = open + 1; at < end; at += 1) {
    const char = code[at]
    if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") depth -= 1
    else if (char === "," && depth === 0) {
      args.push(source.slice(from, at).trim())
      from = at + 1
    }
  }
  const last = source.slice(from, end).trim()
  if (last !== "") args.push(last)
  return { args, end: end + 1 }
}

/** Where each top-level argument of the call whose `(` is at `open` starts and ends, trimmed. */
export function argumentSpans(code: string, open: number): [number, number][] {
  const spans: [number, number][] = []
  let depth = 0
  let from = open + 1
  const push = (to: number) => {
    const text = code.slice(from, to)
    const start = from + (text.length - text.trimStart().length)
    const end = to - (text.length - text.trimEnd().length)
    if (end > start) spans.push([start, end])
  }
  for (let at = open + 1; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if ("([{".includes(char)) depth += 1
    else if (")]}".includes(char)) {
      if (depth === 0) {
        push(at)
        return spans
      }
      depth -= 1
    } else if (char === "," && depth === 0) {
      push(at)
      from = at + 1
    }
  }
  return spans
}

/** Whether a file of App SDK's own repository defines with its sources, by a relative path: `../src/index.ts`. */
export const importsSources = (source: string) =>
  /\bfrom\s*["'](?:\.\.?\/)+(?:[\w-]+\/)*src\/[^"'\n]*["']/u.test(source)

/** Whether `source` imports App SDK by name or as a namespace (`import * as sdk from "@eskais/app-sdk"`). */
export function importsAppSdk(source: string): boolean {
  return appSdkImports(source).length > 0 || /\bimport\s+\*\s+as\s+[\w$]+\s+from\s*["']@eskais\/app-sdk/u.test(source)
}

export function appSdkImports(source: string): ImportDeclaration[] {
  const code = codeOnly(source)
  return [...source.matchAll(importPattern)]
    .filter((match) => code.startsWith("import", match.index))
    .map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
      entry: match[4] ?? rootEntry,
      type: match[1] !== undefined,
      names: (match[2] ?? "")
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .flatMap((part) => {
          const specifier = specifierPattern.exec(part)
          if (specifier === null) return []
          const name = specifier[2] ?? ""
          return [{ name, alias: specifier[3] ?? name, type: specifier[1] !== undefined }]
        }),
    }))
}

export function applyEdits(source: string, edits: readonly Edit[]): string {
  const sorted = edits.toSorted((a, b) => b.start - a.start || b.end - a.end)
  let out = source
  let floor = Infinity
  for (const edit of sorted) {
    if (edit.end > floor) continue
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end)
    floor = edit.start
  }
  return out
}

function specifierText(name: ImportedName, inTypeImport: boolean) {
  const alias = name.alias === name.name ? name.name : `${name.name} as ${name.alias}`
  return name.type && !inTypeImport ? `type ${alias}` : alias
}

const order = (name: ImportedName) => `${name.type ? "1" : "0"}${name.alias.toLowerCase()}`
const localName = (name: { name: string; alias?: string }) => name.alias ?? name.name

function declarationText(declaration: ImportSpecifiers) {
  const names = declaration.names.toSorted((a, b) => (order(a) < order(b) ? -1 : 1))
  const list = names.map((name) => specifierText(name, declaration.type)).join(", ")
  return `import ${declaration.type ? "type " : ""}{ ${list} } from "${declaration.entry}"`
}

/**
 * Rewrites the App SDK imports: drops `removed`, and adds each of `added` to an import of its entry, or a new one after
 * the last import.
 */
export function rewriteImports(
  source: string,
  removed: ReadonlySet<string>,
  added: readonly { name: string; entry: string; type: boolean; alias?: string }[],
): string {
  const declarations = appSdkImports(source)
  const present = new Set(
    declarations
      .flatMap((declaration) => declaration.names.map((name) => name.alias))
      .filter((alias) => !removed.has(alias)),
  )
  const missing = added.filter(
    (name, index) =>
      !present.has(localName(name)) && added.findIndex((other) => localName(other) === localName(name)) === index,
  )
  const edits: Edit[] = []
  const placed = new Set<string>()
  for (const declaration of declarations) {
    const kept = declaration.names.filter((name) => !removed.has(name.alias))
    const joining = missing.filter(
      (name) => name.entry === declaration.entry && !placed.has(name.name) && (!declaration.type || name.type),
    )
    for (const name of joining) placed.add(localName(name))
    if (kept.length === declaration.names.length && joining.length === 0) continue
    const names = [...kept, ...joining.map((name) => ({ name: name.name, alias: localName(name), type: name.type }))]
    const text = names.length === 0 ? "" : declarationText({ ...declaration, names })
    const end = text === "" && source[declaration.end] === "\n" ? declaration.end + 1 : declaration.end
    edits.push({ start: declaration.start, end, text })
  }
  const rest = missing.filter((name) => !placed.has(localName(name)))
  if (rest.length > 0) {
    const entries = [...new Set(rest.map((name) => name.entry))]
    const lines = entries.map((entry) =>
      declarationText({
        entry,
        type: false,
        names: rest
          .filter((name) => name.entry === entry)
          .map((name) => ({ name: name.name, alias: localName(name), type: name.type })),
      }),
    )
    const after = lastImportEnd(source)
    const last = edits.find((edit) => edit.start < after && edit.end >= after)
    if (last === undefined)
      edits.push({
        start: after,
        end: after,
        text: `${after === 0 ? "" : "\n"}${lines.join("\n")}${after === 0 ? "\n" : ""}`,
      })
    else {
      last.text = [last.text, ...lines].filter((text) => text !== "").join("\n")
      if (last.end > after) last.end = after
    }
  }
  return applyEdits(source, edits)
}

/** `text` placed after the file's last import. */
export function insertAfterImports(source: string, text: string): string {
  const at = lastImportEnd(source)
  return source.slice(0, at) + text + source.slice(at)
}

function lastImportEnd(source: string): number {
  const code = codeOnly(source)
  let end = 0
  for (const match of code.matchAll(/^import\b[^;]*?from\s*["'][^"']*["'];?|^import\s*["'][^"']*["'];?/gmu)) {
    end = match.index + match[0].length
  }
  if (end > 0) return end
  const directive = /^(["'])use (?:client|server)\1;?\n/u.exec(source)
  return directive === null ? 0 : directive[0].length
}

/** Whether `name` is used as a value or type anywhere outside its imports. */
export function usesName(source: string, name: string): boolean {
  const code = codeOnly(source)
  const withoutImports = appSdkImports(source).reduceRight(
    (text, declaration) => text.slice(0, declaration.start) + text.slice(declaration.end),
    code,
  )
  return new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`, "u").test(withoutImports)
}

/**
 * The properties of the object literal whose brace is at `open`: each key (none for a spread), value, text and where
 * it starts.
 */
export function propertiesAt(source: string, code: string, open: number) {
  const parsed = argumentsAt(source, code, open)
  if (parsed === undefined) return undefined
  const spans = argumentSpans(code, open)
  const properties = parsed.args.map((text, index) => {
    const start = spans[index]?.[0] ?? open
    const key = /^([\w$]+)\s*(?::|$)/u.exec(text)?.[1]
    if (key === undefined) return { key: undefined, value: text, text, start }
    const value = text
      .slice(text.indexOf(key) + key.length)
      .replace(/^\s*:/u, "")
      .trim()
    return { key, value: value === "" ? key : value, text, start }
  })
  return { properties, end: parsed.end }
}

// Perf: lines past this many cells between the common start and end are mapped by position, not by a full diff.
const diffCells = 4_000_000

/** Where line `line` of `before` landed in `after`: the same line where it's kept, else the nearest kept line's. */
export function lineIn(before: string, after: string, line: number): number {
  if (before === after) return line
  const a = before.split("\n")
  const b = after.split("\n")
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1
    endB -= 1
  }
  const index = line - 1
  if (index < start) return line
  if (index >= endA) return index - endA + endB + 1
  const rows = endA - start
  const columns = endB - start
  if (rows * columns > diffCells) return Math.min(start + Math.round(((index - start) * columns) / rows), endB - 1) + 1
  const lengths = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1))
  for (let i = rows - 1; i >= 0; i -= 1)
    for (let j = columns - 1; j >= 0; j -= 1)
      lengths[i]![j] =
        a[start + i] === b[start + j] ? lengths[i + 1]![j + 1]! + 1 : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!)
  let i = 0
  let j = 0
  let landed = start
  let gapA = start
  let skipped: number | undefined
  const within = (gapEnd: number) => Math.min(landed + (skipped ?? 0), Math.max(landed, gapEnd - 1), endB - 1) + 1
  while (i < rows && j < columns) {
    if (a[start + i] === b[start + j]) {
      if (skipped !== undefined) return within(start + j)
      if (start + i === index) return start + j + 1
      landed = start + j + 1
      gapA = start + i + 1
      i += 1
      j += 1
    } else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) {
      if (start + i === index) skipped = index - gapA
      i += 1
    } else j += 1
  }
  if (skipped === undefined && start + i <= index) skipped = index - gapA
  return within(endB)
}
