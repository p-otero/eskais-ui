import { todoMark } from "./writer.ts"
import { applyEdits, type Edit } from "../migrate-source.ts"
import { expressionEnd } from "./project.ts"
import { commentAbove, readCode, type Code, type Span } from "./syntax.ts"

const declaration = /^[^\S\n]*(export\s+)?(?:const|type)\s+([\w$]+)[^\n=]*=\s*/gmu

export type Declaration = Span & { readonly name: string; readonly exported: boolean }

export const declarations = (source: Code): Declaration[] =>
  [...source.code.matchAll(declaration)].map((match) => ({
    name: match[2] ?? "",
    exported: match[1] !== undefined,
    start: match.index,
    end: expressionEnd(source, match.index + match[0].length),
  }))

const without = (text: string, spans: readonly Span[]) =>
  spans
    .toSorted((a, b) => b.start - a.start)
    .reduce((now, { start, end }) => `${now.slice(0, start)}\n${now.slice(end)}`, text)

/** Whether a file names `name` outside `own`, the declarations it has of it: an enum's object and its type are two. */
export function names(source: Code, own: readonly Span[], name: string): boolean {
  const escaped = name.replaceAll("$", "\\$")
  // Spec: `{ orders: … }` names a key, not the constant.
  const pattern = new RegExp(
    `(?<![\\w$.])(?!(?<=[{,]\\s*)${escaped}\\s*:)${escaped}(?![\\w$])|\\.\\.\\.${escaped}(?![\\w$])`,
    "u",
  )
  const outside = without(source.text, own)
  // Spec: what a mark names is what's left to write with, so it stays until someone does.
  const marks = outside.split("\n").flatMap((line) => line.split(todoMark)[1] ?? [])
  return (
    pattern.test(without(source.code, own)) ||
    marks.some((mark) => pattern.test(mark)) ||
    [...outside.matchAll(/\$\{([^}]*)\}/gu)].some((match) => pattern.test(match[1] ?? ""))
  )
}

/** The edit that takes a declaration out, with the comment above it. */
export function declarationRemoved(source: Code, { start: at, end }: Declaration): Edit {
  const above = commentAbove(source, at)
  const start = above === "" ? at : source.text.lastIndexOf(above.trim(), at)
  const after = /^;?[^\S\n]*(?:\/\/[^\n]*)?\n*/u.exec(source.text.slice(end))?.[0].length ?? 0
  return { start, end: end + after, text: "" }
}

/** `text` without the module's own constants and types that `before` used and nothing uses now. */
export function withoutOrphans(text: string, before: string): string {
  const old = readCode(before)
  const held = declarations(old)
  const used = new Set(
    held.flatMap(({ name }) =>
      names(
        old,
        held.filter((each) => each.name === name),
        name,
      )
        ? [name]
        : [],
    ),
  )
  let now = text
  for (;;) {
    const source = readCode(now)
    const every = declarations(source)
    const edits: Edit[] = every.flatMap((each) => {
      const own = every.filter(({ name }) => name === each.name)
      const isKept = !used.has(each.name) || own.some(({ exported }) => exported) || names(source, own, each.name)
      return isKept ? [] : [declarationRemoved(source, each)]
    })
    if (edits.length === 0) return now
    now = applyEdits(now, edits)
  }
}
