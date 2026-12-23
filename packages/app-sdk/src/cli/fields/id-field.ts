import { readable } from "../../core/readable.ts"
import type { Edit } from "../migrate-source.ts"
import { callText } from "./call-text.ts"

import { localNames } from "./old-resource.ts"
import type { Expression } from "./project.ts"
import { dataSchema } from "./property-schema.ts"
import { ReadType, type ReadSchema } from "./schema.ts"
import { callsFrom, chainOf, isNamed, membersOf, quoted, textOf } from "./syntax.ts"
import type { Draft, FieldDraft } from "./terms.ts"
import { FieldFunction, type FileWriter } from "./writer.ts"

/** The key a record is named by, unless its definition's `id` names another. */
export const idKey = "id"

// Spec: any other schema says more than its type (a format, a limit, a brand), which `number()` and `text()` don't.
function plainFunction(writer: FileWriter, read: ReadSchema | undefined): FieldFunction | undefined {
  if (read === undefined) return FieldFunction.number
  if (read.optional === true || read.nullable === true) return undefined
  if (read.typed !== true) return schemaFunction(writer.project.value(read.at))
  if (read.type === ReadType.number) return FieldFunction.number
  return read.type === ReadType.string ? FieldFunction.text : undefined
}

function schemaFunction({ module, span }: Expression): FieldFunction | undefined {
  const [name, call] = /^[\w$]+\.(number|string)(\(\s*\))$/u.exec(textOf(module, span))?.slice(1) ?? []
  if (call === undefined) return undefined
  return name === ReadType.number ? FieldFunction.number : FieldFunction.text
}

/** `id: data(z.number())` of a definition that has its fields already, in its short form. */
export function shortIds(writer: FileWriter): Edit[] {
  const { module, project } = writer
  const datas = new Set(localNames(module, FieldFunction.data))
  if (datas.size === 0) return []
  return localNames(module, "defineResource").flatMap((name) =>
    [...module.code.matchAll(new RegExp(`(?<![\\w$.])${name}(?=\\s*[<(])`, "gu"))].flatMap((match) => {
      const options = callsFrom(module, match.index).calls.at(-1)?.args[1]
      const members = options === undefined ? undefined : membersOf(module, options)
      const fields = members?.find(isNamed("fields"))?.value
      const naming = members?.find(isNamed(idKey))?.value
      const key = naming === undefined ? idKey : project.string({ module, span: naming })
      const id =
        fields === undefined || key === undefined ? undefined : membersOf(module, fields)?.find(isNamed(key))?.value
      const chain = id === undefined ? undefined : chainOf(module, id)
      const [schema, ...more] = chain?.root.call?.args ?? []
      if (id === undefined || chain === undefined || schema === undefined || more.length > 0) return []
      if (chain.steps.length > 0 || !datas.has(chain.root.name)) return []
      const fn = schemaFunction(project.value({ module, span: schema }))
      return fn === undefined ? [] : [{ ...id, text: `${writer.field(fn)}()` }]
    }),
  )
}

/** The field that names a record, when nothing shows it, filters or sorts by it. */
export function plainId(writer: FileWriter, key: string, read: ReadSchema | undefined): Draft {
  const fn = plainFunction(writer, read)
  const code =
    fn === undefined
      ? `${writer.field(FieldFunction.data)}(${dataSchema(writer, { key, read })})`
      : `${writer.field(fn)}()`
  return { key, todos: [], code }
}

const says = (options: readonly string[], name: string) => options.some((option) => option.startsWith(`${name}:`))
const without = (options: readonly string[], ...names: readonly string[]) =>
  options.filter((option) => !names.some((name) => option.startsWith(`${name}:`)))

type Uses = {
  readonly inList: boolean
  /** A form showed it, to read or to write. */
  readonly inForm: boolean
  readonly isWritten: boolean
  readonly isOptional: boolean
}

/** The field that names a record, when some list had it: read unless a form wrote it, and shown only where it was. */
export function shapedId(writer: FileWriter, draft: FieldDraft, uses: Uses): FieldDraft {
  const { call } = draft
  if (call.fn === FieldFunction.data) return draft
  const shape = (): readonly string[] => {
    if (uses.isWritten) {
      const isAsked = !uses.isOptional && !says(call.options, "required")
      return ["readOnly: false", ...call.options, ...(isAsked ? ["required: true"] : [])]
    }
    const read = without(call.options, "readOnly", "form", "required")
    const labelled = says(read, "label")
    if (!uses.inList && !uses.inForm) return labelled ? read : without(read, "column")
    // Spec: a form shows no field it can't write now, so what one showed is a column to turn on.
    const placed = uses.inList ? read : [...without(read, "column"), `column: ${writer.fromSdk("Column")}.optional`]
    return labelled || says(placed, "column") ? placed : [`label: ${quoted(readable(draft.key))}`, ...placed]
  }
  const shaped = { ...call, options: shape() }
  return { ...draft, call: shaped, code: callText(writer, shaped) }
}
