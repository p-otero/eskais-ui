import { isRefusal, type Refusal } from "../core/refusal.ts"
import type { Resource } from "../resource/resource.ts"
import { readExportRows, type CsvColumn, type CsvExportOptions, type ExportQuery } from "./csv.ts"

/** `value` keeps a number, a boolean or a `Date` as a typed cell. */
export type SheetColumn<T> = CsvColumn<T> & {
  value?: (row: T) => unknown
  /** In characters; from the longest value by default, 8 to 60. */
  width?: number
}

export type XlsxExportOptions<T> = Omit<CsvExportOptions<T>, "columns"> & {
  columns: readonly SheetColumn<T>[]
  /** At most 31 characters. Default "Sheet1". */
  sheet?: string
}

export const xlsxMediaType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/**
 * Text cells are inline strings, never formulas. The writer loads on the first call. A `Date` is written as its
 * wall-clock time here.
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

/** Reads up to the resource's `exportLimit`; over it, answers with a refusal before reading the rest. */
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
