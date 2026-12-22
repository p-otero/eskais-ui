/** A stretch of a file. */
export type Span = { readonly start: number; readonly end: number }

/** A file's text beside its code: the same length, with every string, comment, template and regular expression blank. */
export type Code = { readonly text: string; readonly code: string }

export type Member = {
  readonly key: string | undefined
  /** The expression in `[…]`, for a computed key. */
  readonly computed?: Span
  readonly spread?: boolean
  readonly start: number
  readonly end: number
  readonly value: Span
}

export type Call = { readonly args: readonly Span[]; readonly types?: Span; readonly start: number }
export type Step = { readonly name: string; readonly call?: Call }
/** `z.string().min(1)`: the name it starts with, called or not, and each member after it. */
export type Chain = { readonly root: Step; readonly steps: readonly Step[] }

export type Arrow = { readonly params: readonly Span[]; readonly body: Span; readonly block: boolean }

const openers = "([{"
const closers = ")]}"
const name = /[\w$]+/uy

const regexBefore = /(?:^|[=(,:[!&|?{;+]|=>|\breturn)\s*$/u

function regexEnd(source: string, at: number): number | undefined {
  let inClass = false
  for (let index = at + 1; index < source.length; index += 1) {
    const char = source[index]
    if (char === "\n") return undefined
    if (char === "\\") index += 1
    else if (char === "[") inClass = true
    else if (char === "]") inClass = false
    else if (char === "/" && !inClass) return index + 1
  }
  return undefined
}

function templateEnd(source: string, at: number): number {
  for (let index = at + 1; index < source.length; index += 1) {
    if (source[index] === "\\") index += 1
    else if (source[index] === "`") return index + 1
    else if (source.startsWith("${", index)) {
      let depth = 1
      index += 2
      while (index < source.length && depth > 0) {
        const char = source[index]
        if (char === "`") index = templateEnd(source, index) - 1
        else if (char === '"' || char === "'") index = quotedEnd(source, index) - 1
        else if (char === "{") depth += 1
        else if (char === "}") depth -= 1
        index += 1
      }
      index -= 1
    }
  }
  return source.length
}

// Spec: a quote that doesn't close on its line is an apostrophe in JSX text, not a string.
function quotedEnd(source: string, at: number): number {
  for (let index = at + 1; index < source.length; index += 1) {
    if (source[index] === "\\") index += 1
    else if (source[index] === source[at]) return index + 1
    else if (source[index] === "\n") break
  }
  return at + 1
}

/** `text` with what isn't code blank, quotes kept. */
export function readCode(text: string): Code {
  const out = text.split("")
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) if (out[index] !== "\n") out[index] = " "
  }
  let at = 0
  while (at < text.length) {
    const char = text[at]
    let end = at + 1
    if (text.startsWith("//", at) && text[at - 1] !== ":") {
      const line = text.indexOf("\n", at)
      end = line === -1 ? text.length : line
      blank(at, end)
    } else if (text.startsWith("/*", at)) {
      const close = text.indexOf("*/", at + 2)
      end = close === -1 ? text.length : close + 2
      blank(at, end)
    } else if (char === '"' || char === "'" || char === "`") {
      end = char === "`" ? templateEnd(text, at) : quotedEnd(text, at)
      blank(at + 1, end - 1)
    } else if (char === "/" && regexBefore.test(text.slice(Math.max(0, at - 40), at))) {
      end = regexEnd(text, at) ?? end
      if (end > at + 1) blank(at + 1, end - 1)
    }
    at = end
  }
  return { text, code: out.join("") }
}

export const textOf = ({ text }: Code, { start, end }: Span) => text.slice(start, end)

export function trimmed({ code, text }: Code, { start, end }: Span): Span {
  let from = start
  let to = end
  // Spec: comments are blank in `code`, so the text decides at the ends that only look blank.
  while (from < to && /\s/u.test(code[from] ?? "")) from += 1
  while (to > from && /\s/u.test(code[to - 1] ?? "") && /\s/u.test(text[to - 1] ?? "")) to -= 1
  while (to > from && /\s/u.test(code[to - 1] ?? "")) to -= 1
  return { start: from, end: to }
}

export function closingAt(code: string, open: number): number {
  let depth = 0
  for (let at = open; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if (openers.includes(char)) depth += 1
    else if (closers.includes(char)) {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return -1
}

/** Where the type arguments opened by the `<` at `open` end, when a call or a declaration's end follows them. */
export function typesEnd(code: string, open: number): number | undefined {
  if (!/[\w$]/u.test(code[open - 1] ?? "")) return undefined
  let angles = 0
  for (let at = open; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if (char === "<") angles += 1
    else if (char === ">" && code[at - 1] !== "=") {
      angles -= 1
      if (angles === 0) return /^\s*\(/u.test(code.slice(at + 1, at + 80)) ? at + 1 : undefined
    } else if (openers.includes(char)) {
      const close = closingAt(code, at)
      if (close === -1) return undefined
      at = close
    } else if (char === ";" || closers.includes(char)) return undefined
  }
  return undefined
}

function atTop(code: string, { start, end }: Span, visit: (at: number) => boolean) {
  for (let at = start; at < end; at += 1) {
    const char = code[at] ?? ""
    if (char === "<") {
      const after = typesEnd(code, at)
      if (after !== undefined) {
        at = after - 1
        continue
      }
    }
    if (visit(at)) return
    if (openers.includes(char)) {
      const close = closingAt(code, at)
      if (close === -1) return
      at = close
    }
  }
}

export function splitAt(source: Code, span: Span, separator: string): Span[] {
  const parts: Span[] = []
  let from = span.start
  atTop(source.code, span, (at) => {
    if (source.code.startsWith(separator, at) && at >= from) {
      parts.push(trimmed(source, { start: from, end: at }))
      from = at + separator.length
    }
    return false
  })
  parts.push(trimmed(source, { start: from, end: span.end }))
  return parts
}

export const listOf = (source: Code, open: number, close: number) =>
  splitAt(source, { start: open + 1, end: close }, ",").filter(({ start, end }) => end > start)

/** The expression without its parentheses, `as …`, `satisfies …` and `!`. */
export function bare(source: Code, span: Span): Span {
  let now = trimmed(source, span)
  for (;;) {
    let end = now.end
    atTop(source.code, now, (at) => {
      if (/^\s(?:as|satisfies)\s/u.test(source.code.slice(at, at + 11))) end = at
      return end !== now.end
    })
    let next = trimmed(source, { start: now.start, end })
    if (source.code[next.end - 1] === "!") next = { start: next.start, end: next.end - 1 }
    if (source.code[next.start] === "(" && closingAt(source.code, next.start) === next.end - 1)
      next = trimmed(source, { start: next.start + 1, end: next.end - 1 })
    if (next.start === now.start && next.end === now.end) return now
    now = next
  }
}

const memberKey = /^(?:([\w$]+)|(["'])([^"']*)\2)\s*(:|=(?![=>])|$)/u

/** The members of the object literal at `span`; `undefined` when it isn't one, or holds a method or an accessor. */
export function membersOf(source: Code, span: Span): Member[] | undefined {
  const object = bare(source, span)
  if (source.code[object.start] !== "{" || closingAt(source.code, object.start) !== object.end - 1) return undefined
  const members: Member[] = []
  for (const part of listOf(source, object.start, object.end - 1)) {
    const text = textOf(source, part)
    if (text.startsWith("...")) {
      members.push({ ...part, key: undefined, spread: true, value: { start: part.start + 3, end: part.end } })
      continue
    }
    if (text.startsWith("[")) {
      const close = closingAt(source.code, part.start)
      const colon = source.code.indexOf(":", close)
      if (close === -1 || colon === -1 || colon >= part.end) return undefined
      const value = trimmed(source, { start: colon + 1, end: part.end })
      members.push({ ...part, key: undefined, computed: { start: part.start + 1, end: close }, value })
      continue
    }
    const found = memberKey.exec(text)
    if (found === null) return undefined
    const key = found[1] ?? found[3] ?? ""
    const value = found[4] === "" ? part : trimmed(source, { start: part.start + found[0].length, end: part.end })
    members.push({ ...part, key, value })
  }
  return members
}

export function elementsOf(source: Code, span: Span): Span[] | undefined {
  const array = bare(source, span)
  if (source.code[array.start] !== "[" || closingAt(source.code, array.start) !== array.end - 1) return undefined
  return listOf(source, array.start, array.end - 1)
}

function callAt(source: Code, from: number): { call: Call; end: number } | undefined {
  const { code } = source
  const types = code[from] === "<" ? typesEnd(code, from) : from
  if (types === undefined) return undefined
  const open = types + (/^\s*/u.exec(code.slice(types))?.[0].length ?? 0)
  if (code[open] !== "(") return undefined
  const close = closingAt(code, open)
  if (close === -1) return undefined
  return {
    call: {
      args: listOf(source, open, close),
      start: open,
      ...(types === from ? {} : { types: { start: from + 1, end: types - 1 } }),
    },
    end: close + 1,
  }
}

/** The chain at `span`, when the whole expression is one. */
export function chainOf(source: Code, span: Span): Chain | undefined {
  const { start, end } = bare(source, span)
  const { code } = source
  const steps: Step[] = []
  let at = start
  while (at < end) {
    name.lastIndex = at
    const found = name.exec(code)?.[0]
    if (found === undefined || /^\d/u.test(found)) return undefined
    at += found.length
    const called = callAt(source, at)
    steps.push(called === undefined ? { name: found } : { name: found, call: called.call })
    at = called?.end ?? at
    // Spec: `defineResource<Order>()({ … })` calls what the call answered.
    for (let again = called && callAt(source, at); again !== undefined; again = callAt(source, at)) {
      steps.push({ name: "", call: again.call })
      at = again.end
    }
    at += /^!?\s*/u.exec(code.slice(at))?.[0].length ?? 0
    if (at >= end) break
    const dot = /^\??\.\s*/u.exec(code.slice(at))
    if (dot === null) return undefined
    at += dot[0].length
  }
  const [root, ...rest] = steps
  return root === undefined || at < end ? undefined : { root, steps: rest }
}

export function arrowOf(source: Code, span: Span): Arrow | undefined {
  const { start, end } = bare(source, span)
  const { code } = source
  let at = start
  let params: Span[]
  if (code[at] === "(") {
    const close = closingAt(code, at)
    params = listOf(source, at, close)
    at = close + 1
  } else {
    const single = /^[\w$]+/u.exec(code.slice(at, end))
    if (single === null) return undefined
    params = [{ start: at, end: at + single[0].length }]
    at += single[0].length
  }
  const arrow = /^\s*(?::[^=(]*)?=>\s*/u.exec(code.slice(at, end))
  if (arrow === null) return undefined
  const body = trimmed(source, { start: at + arrow[0].length, end })
  return { params, body, block: code[body.start] === "{" }
}

/** The top-level `c ? a : b` at `span`. */
export function ternaryOf(source: Code, span: Span): { test: Span; yes: Span; no: Span } | undefined {
  let question = -1
  let colon = -1
  let nested = 0
  atTop(source.code, span, (at) => {
    const char = source.code[at]
    if (char === "?" && !/[.?]/u.test(source.code[at + 1] ?? "") && source.code[at - 1] !== "?") {
      if (question === -1) question = at
      else if (colon === -1) nested += 1
    } else if (char === ":" && question !== -1 && colon === -1) {
      if (nested === 0) colon = at
      else nested -= 1
    }
    return colon !== -1
  })
  if (question === -1 || colon === -1) return undefined
  return {
    test: trimmed(source, { start: span.start, end: question }),
    yes: trimmed(source, { start: question + 1, end: colon }),
    no: trimmed(source, { start: colon + 1, end: span.end }),
  }
}

/** A string literal's value, or a template's without holes. */
export function stringAt(source: Code, span: Span): string | undefined {
  const text = textOf(source, bare(source, span))
  const quote = text[0]
  if (text.length < 2 || quote !== text.at(-1) || quote === undefined || !"\"'`".includes(quote)) return undefined
  const inner = text.slice(1, -1)
  if (quote === "`" && inner.includes("${")) return undefined
  if (new RegExp(String.raw`(?<!\\)${quote}`, "u").test(inner)) return undefined
  return inner.replaceAll(/\\(?:u([\da-f]{4})|([\s\S]))/giu, (_all, hex: string | undefined, char: string) =>
    hex === undefined
      ? (({ n: "\n", t: "\t" } as Record<string, string>)[char] ?? char)
      : String.fromCharCode(parseInt(hex, 16)),
  )
}

/** A member of an object, short when it's the variable of its own name. */
export const memberOf = (key: string, value: string) => (key === value ? key : `${key}: ${value}`)

export const quoted = (value: string) => JSON.stringify(value)
export const keyText = (key: string) => (/^[A-Za-z_$][\w$]*$/u.test(key) ? key : quoted(key))

/** The calls of the name at `start`, one after the other: `defineResource<Order>()({ … })` has two. */
export function callsFrom(source: Code, start: number): { calls: Call[]; end: number } {
  const word = /^[\w$]+/u.exec(source.code.slice(start))?.[0] ?? ""
  const calls: Call[] = []
  let end = start + word.length
  for (let found = callAt(source, end); found !== undefined; found = callAt(source, end)) {
    calls.push(found.call)
    end = found.end
  }
  return { calls, end }
}

/** The comment lines right above `start`, as written. */
export function commentAbove({ text, code }: Code, start: number): string {
  let from = start
  while (from > 0 && /\s/u.test(code[from - 1] ?? "")) from -= 1
  const between = text.slice(from, start)
  const first = between.search(/\/[/*]/u)
  // Spec: a comment on the line of what comes before it belongs to that.
  if (first === -1 || (from > 0 && !between.slice(0, first).includes("\n") && !/[{[(]/u.test(code[from - 1] ?? "")))
    return ""
  return `${between.slice(first).trim()}\n`
}

export const isNamed = (key: string) => (member: Member) => member.key === key
