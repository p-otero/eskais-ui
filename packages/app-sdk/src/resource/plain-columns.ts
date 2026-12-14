import { ColumnKind } from "../core/constants.ts"
import type { Text } from "../i18n/locale.ts"
import type { AnyValues } from "../values/values.ts"
import type { EmbeddedColumn } from "./relations.ts"
import { columnKindOf, columnKindOfField, fieldKindOf, optionsOfEnum, propertyAt } from "./resource-schema.ts"
import type { ResourceTexts } from "./resource-texts.ts"
import type { FieldDef, Option, ResolvedColumn } from "./resource-types.ts"
import type { SchemaProperty } from "./schema.ts"
import { wordedCell } from "./worded-cell.ts"

type ValueLabels = Readonly<Record<string, Text>> | undefined

export type ColumnWords = {
  texts: ResourceTexts
  valueLabel(path: string, labels: ValueLabels): (value: string) => string | undefined
  valueOptions(path: string, values: AnyValues, labels: ValueLabels): readonly Option[]
}

/** A column over a record that isn't one of the resource's rows; its words are the catalog's under `fields.<path>`. */
export function plainColumn<Row>(
  { texts, valueLabel, valueOptions }: ColumnWords,
  properties: readonly SchemaProperty[],
  column: EmbeddedColumn<Row>,
  path: string,
  field?: Pick<FieldDef<unknown>, "as" | "label" | "valueLabels" | "values">,
): ResolvedColumn<Row> {
  const property = propertyAt(properties, column.key)
  const fieldKind = field?.as ?? (property ? fieldKindOf(property) : undefined)
  const values = column.values ?? field?.values
  const labels = column.valueLabels ?? field?.valueLabels
  const options = values ? valueOptions(path, values, labels) : optionsOfEnum(property, valueLabel(path, labels))
  const tones = column.tones ?? values?.tones
  const empty = texts.text(column.empty)
  const currency = column.currency ?? texts.locale?.currency
  const typed = property ? columnKindOf(property, tones !== undefined) : ColumnKind.text
  const ownLabel = texts.text(column.label) ?? texts.text(field?.label) ?? texts.field(path)
  return {
    key: column.key,
    label: ownLabel ?? texts.fallback(column.key, property?.title),
    kind:
      column.as ?? columnKindOfField(field?.as) ?? (values ? (tones ? ColumnKind.status : ColumnKind.badge) : typed),
    hidden: column.hidden ?? false,
    ...(tones ? { tones } : {}),
    ...(empty === undefined ? {} : { empty }),
    ...(column.cell ? { cell: wordedCell(column.cell, texts.locale) } : {}),
    ...(column.align === undefined ? {} : { align: column.align }),
    ...(options ? { options } : {}),
    ...(fieldKind === undefined ? {} : { field: fieldKind }),
    ...(currency === undefined ? {} : { currency }),
  }
}
