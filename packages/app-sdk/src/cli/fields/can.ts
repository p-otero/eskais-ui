import type { Expression, Project } from "./project.ts"
import type { Options } from "./terms.ts"
import type { FileWriter } from "./writer.ts"
import {
  arrowOf,
  bare,
  chainOf,
  elementsOf,
  splitAt,
  ternaryOf,
  textOf,
  trimmed,
  type Code,
  type Span,
} from "./syntax.ts"

// Spec: 0.12 asked one function for all of these, so a verb left out here would be allowed where it was refused.
export const everyVerb = ["list", "get", "create", "update", "remove", "export", "import"] as const
export const writes: ReadonlySet<string> = new Set(["create", "update", "remove", "import", "restore"])
export const otherVerbs = ["restore", "history"] as const

/** What a resource can be asked: its service may only read, and only some keep deleted records or a history. */
export type Askable = { readonly readOnly: boolean; readonly also: readonly string[] }

/** What the options of a definition say it can be asked. */
export function askable(writer: FileWriter, options: Options, readOnly: boolean): Askable {
  const audit = options.get("audit")
  const history = audit !== undefined && /\bhistory\b/u.test(writer.text(audit))
  return { readOnly, also: [...(options.has("softDelete") ? ["restore"] : []), ...(history ? ["history"] : [])] }
}

type Known = { readonly known: boolean }
type Answer = Known | { readonly text: string }
type Asked = {
  readonly project: Project
  readonly at: Expression
  readonly names: ReadonlySet<string>
  readonly verb: string
}

const isKnown = (answer: Answer): answer is Known => "known" in answer
const written = (answer: Answer) => (isKnown(answer) ? String(answer.known) : answer.text)
const flipped = (operator: string, same: boolean): Answer => ({ known: operator.startsWith("!") ? !same : same })

const compound = /\|\||&&|\?|=>|[<>=]/u
const wrap = (text: string) => (compound.test(text) ? `(${text})` : text)

function comparison({ project, at, names, verb }: Asked, span: Span): Answer | undefined {
  const source = at.module
  for (const operator of ["!==", "==="]) {
    const sides = splitAt(source, span, operator)
    const [left, right] = sides
    if (sides.length !== 2 || left === undefined || right === undefined) continue
    const other = names.has(textOf(source, left)) ? right : names.has(textOf(source, right)) ? left : undefined
    const value = other === undefined ? undefined : project.string({ module: source, span: other })
    return value === undefined ? undefined : flipped(operator, value === verb)
  }
  return undefined
}

function membership({ project, at, names, verb }: Asked, span: Span): Answer | undefined {
  const source = at.module
  const match = /^([\s\S]+)\.(?:includes|has)\($/u.exec(
    source.code.slice(span.start, source.code.lastIndexOf("(", span.end) + 1),
  )
  if (match === null || source.code[span.end - 1] !== ")") return undefined
  const open = span.start + match[0].length
  if (!names.has(source.text.slice(open, span.end - 1).trim())) return undefined
  const held = project.value({ module: source, span: { start: span.start, end: span.start + (match[1]?.length ?? 0) } })
  const made = /^new\s+Set\s*(?:<[^(]*>)?\(/u.exec(held.module.code.slice(held.span.start, held.span.end))
  const list = made === null ? held.span : { start: held.span.start + made[0].length, end: held.span.end - 1 }
  const values = elementsOf(held.module, list)?.map((each) => project.string({ module: held.module, span: each }))
  return values?.every((value) => value !== undefined) === true ? { known: values.includes(verb) } : undefined
}

function answerOf(asked: Asked, span: Span): Answer | undefined {
  const source = asked.at.module
  const at = bare(source, span)
  const text = textOf(source, at)
  if (text === "true" || text === "false") return { known: text === "true" }
  const choice = ternaryOf(source, at)
  if (choice !== undefined) {
    const test = answerOf(asked, choice.test)
    if (test === undefined) return undefined
    if (isKnown(test)) return answerOf(asked, test.known ? choice.yes : choice.no)
    const yes = answerOf(asked, choice.yes)
    const no = answerOf(asked, choice.no)
    if (yes === undefined || no === undefined) return undefined
    return { text: `${test.text} ? ${written(yes)} : ${written(no)}` }
  }
  for (const [operator, settles] of [
    ["||", true],
    ["&&", false],
  ] as const) {
    const parts = splitAt(source, at, operator)
    if (parts.length < 2) continue
    const left: Answer[] = []
    for (const part of parts) {
      const answer = answerOf(asked, part)
      if (answer === undefined) return undefined
      if (!isKnown(answer)) left.push(answer)
      else if (answer.known === settles) {
        if (left.length === 0) return answer
        left.push(answer)
        break
      }
    }
    // Spec: a last `true` that something falls back to is the answer whatever comes before, and a last `false` too.
    const last = left.at(-1)
    if (last === undefined) return { known: !settles }
    if (isKnown(last)) return last
    if (left.length === 1) return last
    return { text: left.map((each) => (operator === "&&" ? wrap(written(each)) : written(each))).join(` ${operator} `) }
  }
  const compared = comparison(asked, at) ?? membership(asked, at)
  if (compared !== undefined) return compared
  if (source.code[at.start] === "!" && source.code[at.start + 1] !== "=") {
    const answer = answerOf(asked, { start: at.start + 1, end: at.end })
    if (answer === undefined) return undefined
    return isKnown(answer) ? { known: !answer.known } : { text: `!${wrap(answer.text)}` }
  }
  const whole = [...asked.names].flatMap((name) => (name.endsWith(".verb") ? [name.slice(0, -".verb".length)] : []))
  // Spec: a function that gets the whole context may read the verb.
  if (
    whole.some((name) =>
      new RegExp(`(?<![\\w$.])${name}(?![\\w$.]|\\?\\.)`, "u").test(source.code.slice(at.start, at.end)),
    )
  )
    return undefined
  const used = [...asked.names].some((name) =>
    new RegExp(`(?<![\\w$.])${name.replaceAll(".", "\\.")}(?![\\w$])`, "u").test(source.code.slice(at.start, at.end)),
  )
  return used ? undefined : { text }
}

const returned = /^return\b\s*/u

function blockAnswer(asked: Asked, body: Span): Answer | undefined {
  const source: Code = asked.at.module
  let at = trimmed(source, { start: body.start + 1, end: body.end - 1 })
  const guards: { test: string; answer: Answer }[] = []
  const finish = (last: Answer): Answer =>
    guards
      .toReversed()
      .reduce<Answer>((rest, { test, answer }) => ({ text: `${test} ? ${written(answer)} : ${written(rest)}` }), last)
  const lineEnd = (from: number) => {
    const parts = /;|\n(?!\s*[.?:|&)])/u.exec(source.code.slice(from, at.end))
    return parts === null ? at.end : from + parts.index
  }
  while (at.start < at.end) {
    const code = source.code.slice(at.start, at.end)
    const last = returned.exec(code)
    if (last !== null) {
      const start = at.start + last[0].length
      const answer = answerOf(asked, { start, end: lineEnd(start) })
      return answer === undefined ? undefined : finish(answer)
    }
    const guard = /^if\s*\(/u.exec(code)
    if (guard === null) return undefined
    const chain = chainOf(source, { start: at.start, end: closeOf(source.code, at.start + guard[0].length - 1) + 1 })
    const test = chain?.root.call?.args[0]
    if (test === undefined) return undefined
    let from = trimmed(source, { start: closeOf(source.code, at.start + guard[0].length - 1) + 1, end: at.end }).start
    const braces = source.code[from] === "{" ? closeOf(source.code, from) : undefined
    if (braces !== undefined) from = trimmed(source, { start: from + 1, end: braces }).start
    const word = returned.exec(source.code.slice(from, at.end))
    if (word === null) return undefined
    const end = Math.min(lineEnd(from), braces ?? Infinity)
    const answer = answerOf(asked, { start: from + word[0].length, end })
    const asks = answerOf(asked, test)
    if (answer === undefined || asks === undefined) return undefined
    if (!isKnown(asks)) guards.push({ test: asks.text, answer })
    else if (asks.known) return finish(answer)
    const next = trimmed(source, { start: (braces ?? end) + 1, end: at.end })
    at = next
    if (source.code[at.start] === ";") at = trimmed(source, { start: at.start + 1, end: at.end })
  }
  return undefined
}

function closeOf(code: string, open: number) {
  let depth = 0
  for (let at = open; at < code.length; at += 1) {
    if ("([{".includes(code[at] ?? "")) depth += 1
    else if (")]}".includes(code[at] ?? "") && (depth -= 1) === 0) return at
  }
  return code.length
}

type Parameter = {
  readonly names: ReadonlySet<string>
  readonly rest: readonly { name: string; text: string }[]
  readonly whole?: string
}

function parameterOf(source: Code, span: Span | undefined): Parameter | undefined {
  if (span === undefined) return { names: new Set(), rest: [] }
  const text = textOf(source, span)
  const single = /^([\w$]+)(?:\s*:[\s\S]*)?$/u.exec(text)?.[1]
  if (single !== undefined) return { names: new Set([`${single}.verb`]), rest: [], whole: single }
  const list = /^\{([^{}]*)\}/u.exec(text)?.[1]
  if (list === undefined) return undefined
  const parts = list
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "")
  const known = parts.map((part) => ({
    text: part,
    key: /^[\w$]+/u.exec(part)?.[0] ?? "",
    name: /([\w$]+)$/u.exec(part)?.[1] ?? "",
  }))
  return {
    names: new Set(known.filter(({ key }) => key === "verb").map(({ name }) => name)),
    rest: known.filter(({ key }) => key !== "verb"),
  }
}

/** The `can` of a resource by verb; `undefined` when its verbs can't be told apart from the source. */
export function canByVerb(project: Project, can: Expression, options: Askable): string[] | undefined {
  const at = project.value(can)
  if (at.module !== can.module) return undefined
  const arrow = arrowOf(at.module, at.span)
  const parameter = arrow === undefined ? undefined : parameterOf(at.module, arrow.params[0])
  if (arrow === undefined || parameter === undefined) return undefined
  const named = textOf(at.module, at.span)
  const verbs = [
    ...everyVerb.filter((verb) => !(options.readOnly && writes.has(verb))),
    ...otherVerbs.filter(
      (verb) => options.also.includes(verb) || new RegExp(`\\.${verb}\\b|["']${verb}["']`, "u").test(named),
    ),
  ]
  const entries: string[] = []
  for (const verb of verbs) {
    const asked = { project, at, names: parameter.names, verb }
    const answer = arrow.block ? blockAnswer(asked, arrow.body) : answerOf(asked, arrow.body)
    if (answer === undefined) return undefined
    if (isKnown(answer)) {
      if (!answer.known) entries.push(`${verb}: false`)
      continue
    }
    const uses = (name: string) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`, "u").test(answer.text)
    const kept = parameter.rest.filter(({ name }) => uses(name)).map(({ text }) => text)
    const head =
      parameter.whole !== undefined
        ? uses(parameter.whole)
          ? parameter.whole
          : ""
        : kept.length === 0
          ? ""
          : `{ ${kept.join(", ")} }`
    const body = answer.text.startsWith("{") ? `(${answer.text})` : answer.text
    entries.push(`${verb}: (${head}) => ${body}`)
  }
  return entries
}
