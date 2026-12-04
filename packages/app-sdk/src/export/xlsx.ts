import { isRefusal, type Refusal } from "../core/refusal.ts"
import type { Resource } from "../resource/resource.ts"
import { readExportRows, type CsvColumn, type CsvExportOptions, type ExportQuery } from "./csv.ts"

/**
 * A column of an `.xlsx` export: a `CsvColumn` whose `value` keeps a number, a boolean or a `Date` as a typed cell
 * (a sum adds it up, a date sorts as one); without it, the text of `format`, or the row's value at `key`.
 */
export type SheetColumn<T> = CsvColumn<T> & {
  value?: (row: T) => unknown
  /** Its width in characters; from the longest value by default, 8 to 60. */
  width?: number
}

export type XlsxExportOptions<T> = Omit<CsvExportOptions<T>, "columns"> & {
  columns: readonly SheetColumn<T>[]
  /** The sheet's name (31 characters at most); "Sheet1" by default. */
  sheet?: string
}

export const xlsxMediaType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/**
 * Rows as an `.xlsx` workbook of one sheet, its header the columns' labels in bold and frozen, with a filter. The
 * writer loads on the first call (`import()`), and deflates with the platform's `CompressionStream`. Text cells are
 * inline strings, never formulas, so a cell that starts with `=` stays text.
 */
export async function toXlsx<T>(
  rows: readonly T[],
  columns: readonly SheetColumn<T>[],
  options: { sheet?: string } = {},
): Promise<Blob> {
  const { writeXlsx } = await import("./xlsx-write.ts")
  const bytes = await writeXlsx(rows, columns, options.sheet)
  return new Blob([bytes], { type: xlsxMediaType })
}

/**
 * Exports what a query matches as an `.xlsx` workbook in the browser, page after page, up to the resource's
 * `exportLimit`, as `exportCsv` does.
 */
export async function exportXlsx<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: XlsxExportOptions<T>,
  tooLarge: (count: number, limit: number) => string,
): Promise<Blob | Refusal> {
  const rows = await readExportRows(resource, query, options, tooLarge)
  if (isRefusal(rows)) return rows
  return toXlsx(rows, options.columns, options.sheet === undefined ? {} : { sheet: options.sheet })
}
