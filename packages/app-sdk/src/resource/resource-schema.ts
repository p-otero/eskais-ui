import { ColumnKind, FieldKind, JsonFormat, JsonType } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { readable } from "../core/readable.ts"
import type { FieldDef, FieldGroup, Option, ResolvedField } from "./resource-types.ts"
import { zodIntrospect, type Introspect, type SchemaProperty } from "./schema.ts"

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

const formatKinds = new Map<string, FieldKind>([
  [JsonFormat.email, FieldKind.email],
  [JsonFormat.date, FieldKind.date],
  [JsonFormat.dateTime, FieldKind.datetime],
  [JsonFormat.time, FieldKind.time],
  [JsonFormat.duration, FieldKind.duration],
  [JsonFormat.password, FieldKind.password],
])

/** Up to three choices fit beside each other in half a form's width, so they show as radio buttons; more, as a select. */
export function hasFewChoices(choices: readonly unknown[]) {
  return choices.length <= 3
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
  return (introspect(schema) ?? []).map((property) => {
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
      ...(property.minimum === undefined ? {} : { min: property.minimum }),
      ...(property.maximum === undefined ? {} : { max: property.maximum }),
      ...(property.type === undefined ? {} : { valueType: property.type }),
      ...(property.items?.type === undefined ? {} : { itemType: property.items.type }),
    }
  })
}
