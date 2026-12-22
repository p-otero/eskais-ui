import type { Edit } from "../migrate-source.ts"
import { definedValues } from "./defined-values.ts"
import { localNames } from "./old-resource.ts"
import { callsFrom, membersOf, textOf, type Span } from "./syntax.ts"
import { valuesObject } from "./words.ts"
import { answersKept, todoMark, type FileWriter } from "./writer.ts"

function isNew(writer: FileWriter, args: readonly Span[], beside: boolean): boolean {
  const [first] = args
  if (first === undefined || args.length !== 1) return false
  const members = membersOf(writer.module, first)
  if (members === undefined || !textOf(writer.module, first).endsWith("}")) return false
  if (beside) return true
  return members.some(({ key, value }) => {
    const text = writer.project.string({ module: writer.module, span: value })
    return text === undefined || text !== key
  })
}

/**
 * `defineValues(Enum, { messages, labels, tones, order })` as the values with their words and tones in one object. The
 * enum's own object stays for the code that reads it. `beside` a definition in the new form, an object is its values and
 * their words already, also when a word is the value itself.
 */
export function valuesEdits(writer: FileWriter, beside = false): { edits: Edit[]; left: string[] } {
  const { module } = writer
  const edits: Edit[] = []
  const left: string[] = []
  for (const name of localNames(module, "defineValues"))
    for (const match of module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))) {
      const { calls, end } = callsFrom(module, match.index)
      const [call] = calls
      if (call === undefined || isNew(writer, call.args, beside)) continue
      const at = { module, span: { start: match.index, end } }
      const values = writer.reader.valuesIn(at)?.values
      const said = values === undefined ? undefined : definedValues(writer, at, values)
      if (said === undefined || !said.understood) {
        const why =
          '`defineValues` takes each value with its words, `{ paid: "Paid" }` or `{ paid: { label, tone } }`: this one\'s values or options are computed.'
        left.push(why)
        const mark = `/* ${todoMark} ${why} */`
        const before = module.text.slice(0, match.index).trimEnd()
        if (!before.endsWith(mark) && !answersKept(before.slice(before.lastIndexOf("/*"))))
          edits.push({ start: match.index, end: match.index, text: `${mark} ` })
        continue
      }
      if (said.unread !== undefined) {
        const why = `its words were in a catalog this can't read, under ${said.unread}: write each value's label.`
        left.push(why)
        edits.push({ start: match.index, end: match.index, text: `/* ${todoMark} ${why} */ ` })
      }
      edits.push({ start: match.index, end, text: `${name}(${valuesObject(said.values, said.label, said.tone)})` })
    }
  return { edits, left }
}
