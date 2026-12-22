import { localNames } from "./old-resource.ts"
import { type Expression } from "./project.ts"
import { callsFrom, chainOf, membersOf, quoted } from "./syntax.ts"
import type { FileWriter } from "./writer.ts"

/** What a `defineValues(Enum, { messages, labels, tones })` said of each value. */
export function definedValues(writer: FileWriter, expression: Expression, values: readonly string[]) {
  const at = writer.project.value(expression)
  const second = chainOf(at.module, at.span)?.root.call?.args[1]
  const options = second === undefined ? undefined : writer.project.entries({ module: at.module, span: second })
  const read = (name: string) => {
    const found = options?.get(name)
    return found === undefined ? undefined : writer.project.entries(found)
  }
  const labels = read("labels")
  const tones = read("tones")
  const prefix = options?.get("messages")
  const catalog = prefix === undefined ? undefined : writer.project.string(prefix)
  const order = options?.get("order")
  const ordered = order === undefined ? undefined : writer.reader.valuesIn(order)?.values
  const all = ordered ?? values
  const isUnread =
    prefix !== undefined &&
    all.every(
      (value) =>
        labels?.has(value) !== true &&
        (catalog === undefined || writer.words.find(at.module, `${catalog}.${value}`) === undefined),
    )
  return {
    values: all,
    /** Where its words are, when no catalog here has any of them. */
    unread: isUnread && prefix !== undefined ? writer.text(prefix) : undefined,
    label(value: string) {
      const own = labels?.get(value)
      if (own !== undefined) return writer.label(own)
      const found = catalog === undefined ? undefined : writer.words.find(at.module, `${catalog}.${value}`)
      return found === undefined ? undefined : quoted(found)
    },
    tone(value: string) {
      const own = tones?.get(value)
      return own === undefined ? undefined : writer.text(own)
    },
    understood:
      options === undefined
        ? second === undefined
        : [...options.keys()].every((key) => ["labels", "tones", "messages", "order"].includes(key)) &&
          (!options.has("labels") || labels !== undefined) &&
          (!options.has("tones") || tones !== undefined) &&
          (order === undefined || ordered !== undefined),
  }
}

const definition = /\bdefine(?:Resource|Action|BulkAction|Settings|Workflow)\s*[<(]/u

/**
 * The file's own `defineValues` over the same values and tones, declared before its definitions. Its words may be
 * others: the catalog's words of a field go over them.
 */
export function heldValues(
  writer: FileWriter,
  values: readonly string[],
  tone: (value: string) => string | undefined,
): string | undefined {
  const { module } = writer
  const first = module.code.search(definition)
  for (const local of localNames(module, "defineValues"))
    for (const match of module.code.matchAll(
      new RegExp(`^(?:export\\s+)?const\\s+([\\w$]+)\\s*=\\s*(?=${local}\\s*[<(])`, "gmu"),
    )) {
      if (first !== -1 && match.index > first) continue
      const start = match.index + match[0].length
      const { calls, end } = callsFrom(module, start)
      const args = calls[0]?.args ?? []
      // Spec: an object alone is the new form, whose words and tones are in it.
      if (args.length === 0 || (args.length === 1 && args[0] !== undefined && membersOf(module, args[0]) !== undefined))
        continue
      const at = { module, span: { start, end } }
      const own = writer.reader.valuesIn(at)?.values
      const said = own === undefined ? undefined : definedValues(writer, at, own)
      if (
        said?.understood === true &&
        said.values.join("\n") === values.join("\n") &&
        values.every((value) => said.tone(value) === tone(value))
      )
        return match[1]
    }
  return undefined
}
