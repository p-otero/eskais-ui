import { expressionEnd, type Expression, type Module, type Project } from "./project.ts"
import { ReadType, type ReadSchema, type SchemaReader } from "./schema.ts"
import { bare, closingAt, splitAt, stringAt, textOf, trimmed, type Span } from "./syntax.ts"

function declaredType(
  project: Project,
  module: Module,
  name: string,
  seen = new Set<string>(),
): Expression | undefined {
  const alias = new RegExp(`(?<![\\w$.])type\\s+${name}\\s*=\\s*`, "u").exec(module.code)
  if (alias !== null) {
    const start = alias.index + alias[0].length
    return { module, span: trimmed(module, { start, end: expressionEnd(module, start) }) }
  }
  const shape = new RegExp(`(?<![\\w$.])interface\\s+${name}\\s*\\{`, "u").exec(module.code)
  if (shape !== null) {
    const open = shape.index + shape[0].length - 1
    return { module, span: { start: open, end: closingAt(module.code, open) + 1 } }
  }
  const imported = module.imports.get(name)
  const file = imported === undefined ? undefined : project.fileOf(module.file, imported.from)
  if (imported === undefined || file === undefined || seen.has(file) || !/\.[cm]?tsx?$/u.test(file)) return undefined
  return declaredType(project, project.module(file), imported.imported, new Set([...seen, file]))
}

function propertiesOf(reader: SchemaReader, module: Module, span: Span, depth: number): ReadSchema {
  const other: ReadSchema = { type: ReadType.other, at: { module, span } }
  const inner = { start: span.start + 1, end: span.end - 1 }
  const properties = new Map<string, ReadSchema>()
  let from = inner.start
  const parts: Span[] = []
  for (let at = inner.start; at <= inner.end; at += 1) {
    const char = module.code[at] ?? ""
    if (at < inner.end && "([{".includes(char)) at = closingAt(module.code, at)
    else if (
      at === inner.end ||
      char === ";" ||
      char === "," ||
      (char === "\n" && !/^\s*[|&]/u.test(module.code.slice(at, at + 80)))
    ) {
      const part = trimmed(module, { start: from, end: at })
      if (part.end > part.start) parts.push(part)
      from = at + 1
    }
  }
  for (const part of parts) {
    const head = /^(?:readonly\s+)?([\w$]+)(\?)?\s*:\s*/u.exec(textOf(module, part))
    if (head === null) return other
    const read = readType(reader, { module, span: { start: part.start + head[0].length, end: part.end } }, depth + 1)
    properties.set(head[1] ?? "", head[2] === undefined ? read : { ...read, optional: true })
  }
  return { type: ReadType.object, at: { module, span }, properties }
}

/** What a TypeScript type says of a value, for a definition with no schema. */
export function readType(reader: SchemaReader, at: Expression, depth = 0): ReadSchema {
  const read = typeAt(reader, at, depth)
  return zodType.test(textOf(at.module, at.span)) || read.typed === false
    ? { ...read, typed: false }
    : { ...read, typed: true }
}

const zodType = /^z\.(?:infer|output)</u

function typeAt(reader: SchemaReader, at: Expression, depth: number): ReadSchema {
  const { module } = at
  const { project } = reader
  const span = bare(module, at.span)
  const text = textOf(module, span)
  const other: ReadSchema = { type: ReadType.other, at }
  if (depth > 8) return other
  const inferred = /^z\.(?:infer|output)<\s*typeof\s+([\w$]+)\s*>$/u.exec(text)?.[1]
  if (inferred !== undefined) {
    const held = project.named(module, inferred, span.start)
    return held === undefined ? other : reader.read(held)
  }
  const union = splitAt(module, span, "|").filter((part) => part.end > part.start)
  if (union.length > 1) {
    const some = union.filter((part) => !["null", "undefined"].includes(textOf(module, part)))
    const words = union.map((part) => textOf(module, part))
    const empty = {
      ...(words.includes("null") ? { nullable: true } : {}),
      ...(words.includes("undefined") ? { optional: true } : {}),
    }
    const [only] = some
    if (some.length === 1 && only !== undefined)
      return { ...readType(reader, { module, span: only }, depth + 1), ...empty }
    const values = some.map((part) => stringAt(module, part))
    if (values.every((value) => value !== undefined)) return { type: ReadType.enum, at, values, ...empty }
    return { ...other, ...empty }
  }
  if (text === ReadType.string) return { type: ReadType.string, at }
  if (text === ReadType.number) return { type: ReadType.number, at }
  if (text === ReadType.boolean) return { type: ReadType.boolean, at }
  if (text.startsWith("{") && closingAt(module.code, span.start) === span.end - 1)
    return propertiesOf(reader, module, span, depth)
  const list = /^(?:readonly\s+)?([\s\S]+)\[\]$/u.exec(text)?.[1]
  if (list !== undefined) {
    const start = span.end - 2 - list.length
    return {
      type: ReadType.array,
      at,
      item: readType(reader, { module, span: { start, end: span.end - 2 } }, depth + 1),
    }
  }
  const member = /^\(?typeof\s+([\w$]+)\)?\[keyof\s+typeof\s+\1\]$/u.exec(text)?.[1]
  if (member !== undefined) {
    const held = project.named(module, member, span.start)
    const values = held === undefined ? undefined : reader.valuesIn(held)
    return values === undefined ? other : { type: ReadType.enum, at, ...values }
  }
  const [, whole, inside] = /^([\w$]+)\.([\w$]+)$/u.exec(text) ?? []
  if (whole !== undefined && inside !== undefined) {
    const from = module.imports.get(whole)
    const file = from?.imported === "*" ? project.fileOf(module.file, from.from) : undefined
    const found = file === undefined ? undefined : declaredType(project, project.module(file), inside)
    return found === undefined ? other : { ...readType(reader, found, depth + 1), at }
  }
  if (!/^[A-Za-z_$][\w$]*$/u.test(text)) return other
  const found = declaredType(project, module, text)
  return found === undefined ? other : { ...readType(reader, found, depth + 1), at }
}
