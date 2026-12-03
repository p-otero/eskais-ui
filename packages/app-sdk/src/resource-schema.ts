import { ColumnKind, FieldKind, JsonFormat, JsonType } from "./constants.ts"
import type { FieldDef, FieldGroup, Option } from "./resource-types.ts"
import type { SchemaProperty } from "./schema.ts"

export const optionsOfEnum = (property: SchemaProperty | undefined): Option[] | undefined =>
  property?.enum?.map((value) => ({ value, label: value }))

export function columnKindOf(property: SchemaProperty, tones: boolean): ColumnKind {
  if (property.enum) return tones ? ColumnKind.status : ColumnKind.badge
  if (property.type === JsonType.boolean) return ColumnKind.boolean
  if (property.type === JsonType.number || property.type === JsonType.integer) return ColumnKind.number
  if (property.type === JsonType.array) return ColumnKind.tags
  if (property.format === JsonFormat.date) return ColumnKind.date
  if (property.format === JsonFormat.dateTime) return ColumnKind.datetime
  return ColumnKind.text
}

const formatKinds = new Map<string, FieldKind>([
  [JsonFormat.email, FieldKind.email],
  [JsonFormat.date, FieldKind.date],
  [JsonFormat.dateTime, FieldKind.datetime],
  [JsonFormat.time, FieldKind.time],
  [JsonFormat.duration, FieldKind.duration],
])

export function fieldKindOf(property: SchemaProperty | undefined): FieldKind {
  if (!property) return FieldKind.text
  if (property.enum) return property.enum.length <= 4 ? FieldKind.radio : FieldKind.select
  if (property.type === JsonType.boolean) return FieldKind.switch
  if (property.type === JsonType.number || property.type === JsonType.integer) return FieldKind.number
  if (property.type === JsonType.array) return FieldKind.tags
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
