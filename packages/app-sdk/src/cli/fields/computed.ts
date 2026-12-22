import { callText } from "./call-text.ts"
import { draftField } from "./draft.ts"
import { noRules, type FieldDraft, type Options, type Told } from "./terms.ts"
import type { FileWriter } from "./writer.ts"

/** A column worked out from the row: its field, the function over the row and what its list said. */
export type Computed = { readonly draft: FieldDraft; readonly value: string; readonly column: Options }

export const computedDraft = (writer: FileWriter, told: Told, isOptional: boolean, place: string | undefined) =>
  draftField(writer, told, {
    inList: true,
    optionalColumn: isOptional,
    inForm: true,
    readOnly: true,
    schemaStays: true,
    place,
    takes: noRules,
  })

/** The field of a computed column under `key`, which isn't `name` when the record has a value of that name. */
export function computedField(
  writer: FileWriter,
  key: string,
  { draft, value, column }: Computed,
  { name, isFirstSort }: { readonly name: string; readonly isFirstSort: boolean },
): Computed {
  const todos = [...draft.todos]
  if (key !== name)
    todos.push(`its column showed another value under the key of the record's own \`${name}\`: it's \`${key}\` here.`)
  const sortable = column.get("sortable")
  if (isFirstSort && (sortable === undefined || writer.project.string(sortable) === undefined))
    todos.push(
      "the list started sorted by it, and only the server sorts a whole list: say the server's name for it in `sortable`, or start with another.",
    )
  const call = { ...draft.call, options: [...draft.call.options, "computed: true"] }
  return { draft: { ...draft, key, call, code: callText(writer, call), todos }, value, column }
}
