import { FieldKind, JsonFormat, JsonType } from "../core/constants.ts"
import { readable } from "../core/readable.ts"
import type { Option, ResolvedField } from "./resource-types.ts"
import { zodIntrospect, type SchemaProperty } from "./schema.ts"

const optionsOfEnum = (property: SchemaProperty | undefined): Option[] | undefined =>
  property?.enum?.map((value) => ({ value, label: readable(value) }))

function kindOfFormat(format: string | undefined): FieldKind | undefined {
  if (format === JsonFormat.email) return FieldKind.email
  if (format === JsonFormat.date) return FieldKind.date
  if (format === JsonFormat.dateTime) return FieldKind.datetime
  if (format === JsonFormat.time) return FieldKind.time
  if (format === JsonFormat.duration) return FieldKind.duration
  if (format === JsonFormat.password) return FieldKind.password
  return undefined
}

type NumberLimits = { min?: number; max?: number; multipleOf?: number }

// Spec: an integer's own range (Zod writes ±(2^53 − 1) for `z.int()`) isn't a limit: a control that counts its steps
// from a minimum that far loses the digits near zero.
function numberLimits(property: SchemaProperty | undefined): NumberLimits {
  const { minimum, maximum, multipleOf } = property ?? {}
  return {
    ...(minimum === undefined || minimum <= Number.MIN_SAFE_INTEGER ? {} : { min: minimum }),
    ...(maximum === undefined || maximum >= Number.MAX_SAFE_INTEGER ? {} : { max: maximum }),
    ...(multipleOf === undefined || multipleOf <= 0 ? {} : { multipleOf }),
  }
}

function isMultiple(value: number, of: number) {
  const times = value / of
  return Math.abs(times - Math.round(times)) < 1e-9
}

/**
 * How far one press of an arrow moves a number field: its schema's `multipleOf`. `undefined`, for the control's default
 * of 1, without one, for an amount with cents, or where steps counted from `min` would miss the multiples.
 */
export function numberStep({
  kind,
  min = 0,
  multipleOf,
  minorUnits,
}: NumberLimits & { kind: FieldKind; minorUnits?: boolean | undefined }): number | undefined {
  if (multipleOf === undefined || !isMultiple(min, multipleOf)) return undefined
  return (kind === FieldKind.currency || minorUnits === true) && multipleOf < 1 ? undefined : multipleOf
}

// Spec: up to three choices fit beside each other in half a form's width, as radio buttons; more are a select.
function hasFewChoices(choices: readonly unknown[]) {
  return choices.length <= 3
}

function fieldKindOf(property: SchemaProperty | undefined): FieldKind {
  if (!property) return FieldKind.text
  if (property.enum) return hasFewChoices(property.enum) ? FieldKind.radio : FieldKind.select
  if (property.type === JsonType.boolean) return FieldKind.switch
  if (property.type === JsonType.number || property.type === JsonType.integer) return FieldKind.number
  if (property.type === JsonType.array) return property.items?.enum ? FieldKind.checkbox : FieldKind.tags
  const byFormat = kindOfFormat(property.format)
  return byFormat ?? ((property.maxLength ?? 0) > 255 ? FieldKind.textarea : FieldKind.text)
}

const always = () => true
const never = () => false

/** What a schema says of its properties, as a form's fields: the package's own settings have no field functions. */
export function schemaFields(schema: unknown): ResolvedField<Record<string, unknown>>[] {
  return (zodIntrospect(schema) ?? []).map((property) => {
    const options = optionsOfEnum(property) ?? optionsOfEnum(property.items)
    return {
      key: property.key,
      label: property.title ?? readable(property.key),
      kind: fieldKindOf(property),
      required: property.required,
      multiple: property.type === JsonType.array,
      readOnly: property.readOnly ? always : never,
      hidden: never,
      colSpan: 1,
      ...(property.description === undefined ? {} : { description: property.description }),
      ...(options ? { options } : {}),
      ...numberLimits(property),
      ...(property.type === undefined ? {} : { valueType: property.type }),
      ...(property.items?.type === undefined ? {} : { itemType: property.items.type }),
    }
  })
}
