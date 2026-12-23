import { callText } from "./call-text.ts"
import type { Expression } from "./project.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { arrowOf, textOf } from "./syntax.ts"
import type { Draft, FieldDraft, Options, Told } from "./terms.ts"
import { FieldFunction, type FileWriter } from "./writer.ts"

const element = /<(?:[A-Za-z]|>)|\bcreateElement\b/u
const sum = /^[\w$.\s+\-*/%()?]+$/u
const worded = /^`[^`]*`$|^"[^"]*"$|(?:\.to\w*String|\.toFixed|\.join|\.to\w*Case|\bformat\w*)\([^()]*\)$/iu

function answered(value: Expression, properties: ReadonlyMap<string, ReadSchema>): FieldFunction | undefined {
  const arrow = arrowOf(value.module, value.span)
  const [line] = arrow?.params.map((span) => textOf(value.module, span)) ?? []
  if (arrow === undefined || arrow.block || line === undefined || !/^[\w$]+$/u.test(line)) return undefined
  const body = textOf(value.module, arrow.body).trim()
  const reads = new RegExp(`(?<![\\w$.])${line.replaceAll("$", "\\$")}\\.([\\w$]+)`, "gu")
  const types = [...body.matchAll(reads)].map((match) => properties.get(match[1] ?? "")?.type)
  // Spec: a sum of the line's numbers is one, and any other name in it could be a text.
  const rest = body.replaceAll(reads, "0").replaceAll(/\bMath\.\w+|\bNumber\b/gu, "")
  if (
    types.length > 0 &&
    types.every((type) => type === ReadType.number) &&
    sum.test(body) &&
    !/[A-Za-z_$]/u.test(rest)
  )
    return FieldFunction.number
  const isText = types.length === 1 && types[0] === ReadType.string && rest === "0"
  return isText || worded.test(body) ? FieldFunction.text : undefined
}

const childKey = (name: string) => name.replaceAll(/\.(\w)/gu, (_dot, first: string) => first.toUpperCase())

/** A column of a line or a group under a key it doesn't have, which its `value` or its `cell` worked out. */
export function computedChild(
  writer: FileWriter,
  { key, column, properties }: { key: string; column: Options; properties: ReadonlyMap<string, ReadSchema> },
  draftOf: (told: Told) => FieldDraft,
): { readonly draft: Draft; readonly value: string } | undefined {
  const name = column.has("value") ? "value" : "cell"
  const value = column.get(name)
  if (value === undefined) return undefined
  const text = writer.text(value).replaceAll(/\s+/gu, " ")
  // Spec: the server sorts no lines, so 0.12's `sortable` did nothing there.
  const given = new Map([...column].filter(([each]) => each !== name && each !== "sortable"))
  const draft = draftOf({ key, column: given })
  const params = arrowOf(value.module, value.span)?.params.length ?? 1
  const isDrawn = element.test(text)
  const isLost = isDrawn || params > 1
  const fn = isLost ? undefined : answered(value, properties)
  const isTyped = draft.call.fn !== FieldFunction.text
  const todos = [...draft.todos]
  if (isDrawn)
    todos.push(
      `its ${name} drew \`${text}\`: answer the value it shows in \`computed\`, and draw it with \`withUi(…, { cell: … })\`.`,
    )
  else if (isLost)
    todos.push(
      `its ${name} read more than the line, \`${text}\`, which is all \`computed\` gets: work it out from that.`,
    )
  else if (fn === undefined && !isTyped)
    todos.push("`text` is a guess of what its function answers: a number takes `number` or `money`.")
  else if (isTyped && fn === FieldFunction.text)
    todos.push(
      `its function answers a text and its column was a \`${draft.call.fn}\`: answer the value without its words.`,
    )
  // Spec: a made-up number would show as a real one, so that one doesn't compile until it's written.
  const blank = isTyped ? "() => undefined" : '() => ""'
  const call = {
    ...draft.call,
    fn: fn === FieldFunction.number && !isTyped ? FieldFunction.number : draft.call.fn,
    options: [...draft.call.options, "computed: true"],
  }
  return {
    draft: { key: childKey(key), code: callText(writer, call), todos },
    value: isLost ? blank : writer.text(value),
  }
}
