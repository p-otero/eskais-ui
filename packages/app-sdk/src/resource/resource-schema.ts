import { ColumnKind, FieldKind, JsonFormat, JsonType } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { readable } from "../core/readable.ts"
import { declaresMoney, type MoneyDef } from "../money/amount.ts"
import type { FieldDef, FieldGroup, Option, ResolvedField } from "./resource-types.ts"
import { zodIntrospect, type Introspect, type SchemaProperty } from "./schema.ts"
import type { AnyValues } from "../values/values.ts"

export const optionsOfEnum = (
  property: SchemaProperty | undefined,
  labelOf?: (value: string) => string | undefined,
): Option[] | undefined => property?.enum?.map((value) => ({ value, label: labelOf?.(value) ?? readable(value) }))

export function columnKindOf(property: SchemaProperty, tones: boolean): ColumnKind {
  if (property.enum) return tones ? ColumnKind.status : ColumnKind.badge
  if (property.type === JsonType.boolean) return ColumnKind.boolean
  if (property.type === JsonType.number || property.type === JsonType.integer) return ColumnKind.number
  if (property.type === JsonType.array) return ColumnKind.tags
  if (property.format === JsonFormat.uri || property.format === JsonFormat.url) return ColumnKind.link
  if (property.format === JsonFormat.date) return ColumnKind.date
  if (property.format === JsonFormat.dateTime) return ColumnKind.datetime
  return ColumnKind.text
}

const fieldColumns = new Map<FieldKind, ColumnKind>([
  [FieldKind.number, ColumnKind.number],
  [FieldKind.currency, ColumnKind.currency],
  [FieldKind.date, ColumnKind.date],
  [FieldKind.datetime, ColumnKind.datetime],
  [FieldKind.switch, ColumnKind.boolean],
  [FieldKind.tags, ColumnKind.tags],
])

/** The column that shows what a field of `kind` holds, for the kinds whose value a column formats. */
export function columnKindOfField(kind: FieldKind | undefined): ColumnKind | undefined {
  return kind === undefined ? undefined : fieldColumns.get(kind)
}

type DeclaredMoney = MoneyDef<never> & { readonly as?: string | undefined }

/**
 * The kind of a column or field that names none, from the first declaration that says its value is money: `number`
 * beside an `as: number` (an amount without its symbol), else `currency`.
 */
export function moneyKind(
  declared: readonly (DeclaredMoney | undefined)[],
): typeof FieldKind.currency | typeof FieldKind.number | undefined {
  const money = declared.find(declaresMoney)
  if (!money) return undefined
  return money.as === FieldKind.number ? FieldKind.number : FieldKind.currency
}

const formatKinds = new Map<string, FieldKind>([
  [JsonFormat.email, FieldKind.email],
  [JsonFormat.date, FieldKind.date],
  [JsonFormat.dateTime, FieldKind.datetime],
  [JsonFormat.time, FieldKind.time],
  [JsonFormat.duration, FieldKind.duration],
  [JsonFormat.password, FieldKind.password],
])

type NumberLimits = { min?: number; max?: number; multipleOf?: number }

/**
 * The schema's limits for a number field. An integer's own range (Zod writes ±(2^53 − 1) for `z.int()`) isn't one: a
 * control that counts its steps from a minimum that far loses the digits near zero.
 */
export function numberLimits(property: SchemaProperty | undefined): NumberLimits {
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

/** Up to three choices fit beside each other in half a form's width, so they show as radio buttons; more, as a select. */
export function hasFewChoices(choices: readonly unknown[]) {
  return choices.length <= 3
}

export function kindOfValues(values: AnyValues): FieldKind {
  return hasFewChoices(values.list) ? FieldKind.radio : FieldKind.select
}

export function fieldKindOf(property: SchemaProperty | undefined): FieldKind {
  if (!property) return FieldKind.text
  if (property.enum) return hasFewChoices(property.enum) ? FieldKind.radio : FieldKind.select
  if (property.type === JsonType.boolean) return FieldKind.switch
  if (property.type === JsonType.number || property.type === JsonType.integer) return FieldKind.number
  if (property.type === JsonType.array) return property.items?.enum ? FieldKind.checkbox : FieldKind.tags
  const byFormat = property.format === undefined ? undefined : formatKinds.get(property.format)
  return byFormat ?? ((property.maxLength ?? 0) > 255 ? FieldKind.textarea : FieldKind.text)
}

export function propertyAt(properties: readonly SchemaProperty[], path: string): SchemaProperty | undefined {
  const [head, ...rest] = path.split(".")
  const property = properties.find((entry) => entry.key === head)
  if (!property || rest.length === 0) return property
  return property.properties ? propertyAt(property.properties, rest.join(".")) : undefined
}

export function isGroup<T>(entry: FieldDef<T> | FieldGroup<T>): entry is FieldGroup<T> {
  return "group" in entry
}

const always = () => true
const never = () => false

/** A field's `hidden` as resolved: asked with the context it's given, or with no record or session. */
export function fieldHidden<T>(hidden: FieldDef<T>["hidden"]): ResolvedField<T>["hidden"] {
  if (!isFunction(hidden)) return hidden === true ? always : never
  return (values, context) => hidden(values, context ?? { row: undefined, values, session: undefined })
}

/** A field's `readOnly` as resolved; `fixed` (the schema's `readOnly`) makes it read-only either way. */
export function fieldReadOnly<T>(readOnly: FieldDef<T>["readOnly"], fixed = false): ResolvedField<T>["readOnly"] {
  if (isFunction(readOnly))
    return (row, context) => readOnly(row, context ?? { row, values: row ?? {}, session: undefined })
  return readOnly === true || fixed ? always : never
}

export function schemaFields(
  schema: unknown,
  introspect: Introspect = zodIntrospect,
): ResolvedField<Record<string, unknown>>[] {
  return fieldsOfProperties(introspect(schema) ?? [])
}

export function fieldsOfProperties(properties: readonly SchemaProperty[]): ResolvedField<Record<string, unknown>>[] {
  return properties.map((property) => {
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
