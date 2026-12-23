import { callText } from "./call-text.ts"
import { commented, draftField } from "./draft.ts"
import type { Expression } from "./project.ts"
import { elementsOf, quoted } from "./syntax.ts"
import { noRules, type Options } from "./terms.ts"
import type { FileWriter } from "./writer.ts"

type Stat = { readonly key: string; readonly options: Options | undefined }

function statsIn(writer: FileWriter, stats: Expression): Stat[] | undefined {
  const { project } = writer
  const { module, span } = project.value(stats)
  const found = elementsOf(module, span)?.map((each): Stat | undefined => {
    const at = { module, span: each }
    const options = project.entries(at)
    const named = options === undefined ? at : options.get("key")
    const key = named === undefined ? undefined : project.string(named)
    return key === undefined ? undefined : { key, options }
  })
  return found?.every((each) => each !== undefined) === true ? found : undefined
}

/** A `summary` whose figures are fields by their key, and not a list; `undefined` when it has no list. */
export function summaryText(
  writer: FileWriter,
  summary: Expression,
  resource: string | undefined,
  todos: string[],
): string | undefined {
  const { project, reader } = writer
  const parts = project.entries(summary)
  const stats = parts?.get("stats")
  if (parts === undefined || stats === undefined || project.entries(stats) !== undefined) return undefined
  const found = statsIn(writer, stats)
  if (found === undefined) {
    todos.push(
      `the summary's \`stats: ${writer.text(stats).replaceAll(/\s+/gu, " ")}\` is an object of field functions now, by the figure's key.`,
    )
    return undefined
  }
  const schema = parts.get("schema")
  const figures = schema === undefined ? undefined : reader.read(schema)
  const fields = found.map(({ key, options }) => {
    const read = key.split(".").reduce((at, part) => (at === undefined ? undefined : at.properties?.get(part)), figures)
    const draft = draftField(
      writer,
      { key, column: options, read },
      {
        inList: true,
        optionalColumn: false,
        inForm: true,
        readOnly: true,
        schemaStays: true,
        place: undefined,
        takes: noRules,
      },
    )
    const worded =
      resource === undefined || options?.has("label") === true
        ? undefined
        : writer.words.find(writer.module, `resources.${resource}.fields.summary.${key}`)
    const named = draft.call.options.filter((option) => !option.startsWith("label: "))
    const code =
      worded === undefined
        ? draft.code
        : callText(writer, { ...draft.call, options: [`label: ${quoted(worded)}`, ...named] })
    return `${commented(draft.todos)}${/^[\w$]+$/u.test(key) ? key : quoted(key)}: ${code}`
  })
  const others = [...parts].map(([name, value]) =>
    name === "stats" ? `stats: { ${fields.join(",\n")} }` : `${name}: ${writer.text(value)}`,
  )
  return `summary: { ${others.join(", ")} }`
}
