import { JsonType } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"
import { jsonSchemaOf, SchemaIo } from "../resource/schema.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import { FieldType, Loaded, Stage } from "./field-constants.ts"
import { rulesOf, type Json } from "./field-rules.ts"
import { holdsList, inputKeyOf, isStored, isUnchecked, isWritten, saidOf, type FieldSaid } from "./field-said.ts"
import type { AnyField, Fields } from "./field.ts"

const defined = (entries: Json): Json =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined))

function jsonOfSchema(schema: StandardSchema | undefined, io: SchemaIo): Json {
  try {
    const json = jsonSchemaOf(schema, io)
    if (!isRecord(json)) return {}
    const { $schema: _dialect, ...rest } = json
    return rest
  } catch {
    // Spec: a type JSON Schema can't hold still validates; it's only left undescribed.
    return {}
  }
}

const passes = (schema: StandardSchema, value: unknown) => {
  try {
    const result = schema["~standard"].validate(value)
    return !(result instanceof Promise) && result.issues === undefined
  } catch {
    return false
  }
}

/** Spec: Zod Mini offers no JSON Schema, and an id's type decides how the URL's text is read: its schema is asked. */
function dataJson(schema: StandardSchema | undefined, io: SchemaIo): Json {
  const json = jsonOfSchema(schema, io)
  if (Object.keys(json).length > 0 || schema === undefined) return json
  const [takesNumber, takesText] = [passes(schema, 1), passes(schema, "1")]
  if (takesNumber === takesText) return {}
  return { type: takesNumber ? JsonType.number : JsonType.string }
}

function relatedJson(said: FieldSaid, written: boolean): Json {
  if (!written && said.load !== true && said.carries !== undefined) return jsonOfSchema(said.carries, SchemaIo.output)
  const target = said.resource?.()
  const fieldJson = (key: string): Json => {
    const field = target?.fields[key]
    if (field !== undefined) return holdingJson(field, undefined)
    const { type } = target?.properties().find((property) => property.key === key) ?? {}
    return type === undefined ? {} : { type }
  }
  const idField = target === undefined ? "id" : target.idField
  if (written || said.load === true) return idField === undefined ? { type: JsonType.string } : fieldJson(idField)
  const held = [...new Set([idField, said.show].filter((key) => key !== undefined))]
  return {
    type: JsonType.object,
    properties: Object.fromEntries(held.map((key) => [key, fieldJson(key)])),
    required: held,
  }
}

function valueJson(field: AnyField, stage: Stage | undefined): Json {
  const said = saidOf(field)
  if (field.type === FieldType.relation) return relatedJson(said, stage !== undefined)
  if (field.type === FieldType.lines || field.type === FieldType.group)
    return fieldsJson(said.fields ?? {}, stage === undefined ? undefined : Stage.create, said.hidden)
  const json = rulesOf(field.type)?.json
  return json === undefined
    ? dataJson(said.schema, stage === undefined ? SchemaIo.output : SchemaIo.input)
    : json(field, stage)
}

function holdingJson(field: AnyField, stage: Stage | undefined): Json {
  const said = saidOf(field)
  const own = field.type === FieldType.data ? {} : jsonOfSchema(said.schema, SchemaIo.input)
  const one = defined({ ...own, ...valueJson(field, stage) })
  if (!holdsList(field)) return one
  return defined({ type: JsonType.array, items: one, minItems: said.min, maxItems: said.max })
}

/** One field as JSON Schema: in the record without a `stage`, in a body with one. */
export function jsonOf(field: AnyField, stage: Stage | undefined): Json {
  const said = saidOf(field)
  const value = holdingJson(field, stage)
  const words = defined({
    title: isString(said.label) ? said.label : undefined,
    description: isString(said.description) ? said.description : undefined,
    readOnly: stage === undefined && said.readOnly === true ? true : undefined,
  })
  return said.nullable === true ? { ...words, anyOf: [value, { type: JsonType.null }] } : { ...value, ...words }
}

/** Whether a form of `stage` asks for the field; a record has every stored one. */
export const isIn = (field: AnyField, stage: Stage | undefined): boolean =>
  stage === undefined
    ? isStored(field)
    : isWritten(field) && (saidOf(field).only === undefined || saidOf(field).only === stage)

/** Whether a body of `stage` has the field: what's only in the form is never sent, so no schema asks for it. */
export const isSent = (field: AnyField, stage: Stage | undefined): boolean => isIn(field, stage) && isStored(field)

/** The rules that hide fields, by key: a body can't promise what one may leave out. */
export type HiddenRules = Readonly<Record<string, unknown>>

/** Whether a create always sends the field: it's `required`, and no rule hides it. */
export const isPromised = (key: string, field: AnyField, hidden: HiddenRules | undefined): boolean =>
  saidOf(field).required === true && (hidden?.[key] ?? hidden?.[inputKeyOf(key, field)]) === undefined

/** Fields as an object of JSON Schema: the record without a `stage`, the body of a create or an edit with one. */
export function fieldsJson(fields: Fields, stage: Stage | undefined, hidden?: HiddenRules): Json {
  const shown = Object.entries(fields).filter(([, field]) => isSent(field, stage))
  const keyOf = (key: string, field: AnyField) => (stage === undefined ? key : inputKeyOf(key, field))
  const isRequired = (key: string, field: AnyField) =>
    stage === undefined
      ? saidOf(field).loaded !== Loaded.detail && !isUnchecked(field)
      : stage === Stage.create && isPromised(key, field, hidden)
  const required = shown.filter(([key, field]) => isRequired(key, field)).map(([key, field]) => keyOf(key, field))
  return {
    type: JsonType.object,
    properties: Object.fromEntries(shown.map(([key, field]) => [keyOf(key, field), jsonOf(field, stage)])),
    ...(required.length === 0 ? {} : { required }),
  }
}
