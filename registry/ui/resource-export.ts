import {
  ColumnKind,
  defineExport,
  ExportFormat,
  isOneOf,
  shownAmount,
  valueAt,
  type Export,
  type ExportCell,
  type ExportColumn,
  type ResolvedColumn,
  type Resource,
} from "@eskais/app-sdk"

import { exportText } from "@/components/ui/resource-cell"
import { isRecord } from "@/lib/narrow"

/** "Export CSV" (`true`), a menu of `formats`, a `defineExport` of the resource, or `false`. */
type ExporterOption<T = unknown, Id = unknown, F = unknown> =
  | boolean
  | { formats: readonly ExportFormat[] }
  | Export<T, Id, F>

const isoDay = /^\d{4}-\d{2}-\d{2}$/u

function sheetValue<T>(column: ResolvedColumn<T>, row: T, text: string): unknown {
  if (column.relation) return text
  const raw = valueAt(row, column.key)
  switch (column.kind) {
    case ColumnKind.number:
    case ColumnKind.currency:
      return typeof raw === "number" ? shownAmount(column, raw, row) : text
    case ColumnKind.boolean:
      return typeof raw === "boolean" ? raw : text
    case ColumnKind.date:
    case ColumnKind.datetime:
    case ColumnKind.relativeTime: {
      if (typeof raw !== "string" && !(raw instanceof Date)) return text
      const date =
        typeof raw === "string" && isoDay.test(raw)
          ? new Date(Number(raw.slice(0, 4)), Number(raw.slice(5, 7)) - 1, Number(raw.slice(8, 10)))
          : new Date(raw)
      return Number.isNaN(date.getTime()) ? text : date
    }
    default:
      return text
  }
}

function isExport<T, Id, F>(option: ExporterOption<T, Id, F>): option is Export<T, Id, F> {
  return isRecord(option) && "run" in option && "resource" in option
}

/** The export a table offers: its own `defineExport`, or one over its columns in the formats it names. */
function exporterOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  option: ExporterOption<T, Id, F>,
  columns: readonly ResolvedColumn<T>[],
): Export<T, Id, F> | undefined {
  if (option === false) return undefined
  if (isExport(option)) return option
  const formats = option === true ? [ExportFormat.csv] : option.formats
  return defineExport(resource, {
    formats,
    columns: columns.map((column) => ({ key: column.key, label: column.label })),
  })
}

/** Cells as the table words them (money, dates, relations, options), for every column whose export gives none. */
function tableCells<T>(columns: readonly ResolvedColumn<T>[], locale: string | undefined) {
  const byKey = new Map(columns.map((column) => [column.key, column]))
  return (column: ExportColumn<T>, row: T): ExportCell | undefined => {
    const shown = byKey.get(column.key)
    if (!shown || column.custom) return undefined
    const text = exportText(shown, row, locale)
    return { text, value: sheetValue(shown, row, text) }
  }
}

const exportFormatValues = Object.values(ExportFormat)

const isExportFormat = (value: unknown): value is ExportFormat => isOneOf(exportFormatValues, value)

export { exporterOf, isExport, isExportFormat, tableCells }
export type { ExporterOption }
