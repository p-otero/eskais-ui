import { childFields, draftField } from "./draft.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { recordRules, type Draft } from "./terms.ts"
import { reviewMark, type FileWriter } from "./writer.ts"

// Spec: only the record's page can show them, and in 0.12 nothing said how: the app drew them itself, or left them out.
export function shownLines(
  writer: FileWriter,
  key: string,
  read: ReadSchema,
  isReadOnly: boolean,
  place: string | undefined,
): Draft | undefined {
  const item = read.type === ReadType.array && read.nullable !== true ? read.item : undefined
  const isPlain =
    read.kept !== true &&
    read.refined !== true &&
    item?.type === ReadType.object &&
    item.refined !== true &&
    item.kept !== true &&
    item.properties !== undefined &&
    item.properties.size > 0 &&
    [...item.properties.values()].every(
      (each) =>
        each.type !== ReadType.other &&
        each.type !== ReadType.object &&
        each.type !== ReadType.array &&
        each.optional !== true &&
        each.refined !== true &&
        each.kept !== true,
    )
  const written = isPlain ? childFields(writer, item, place, { isShown: true }) : undefined
  if (written === undefined) return undefined
  const drafted = draftField(
    writer,
    { key, read, children: { list: true, ...written } },
    {
      inList: false,
      optionalColumn: false,
      inForm: false,
      readOnly: isReadOnly,
      schemaStays: false,
      place,
      takes: recordRules,
    },
  )
  return {
    ...drafted,
    todos: [
      ...drafted.todos,
      `${reviewMark} \`${key}\` is on the record's page now, and nothing said to show it: give its amounts \`money\`, or write \`data(…)\` to keep it out of sight.`,
    ],
  }
}
