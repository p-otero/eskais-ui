import { readCsvBook } from "@/lib/sheet-csv"
import { SheetReadError, type SheetBook, type SheetGrid } from "@/lib/sheet-types"

export const SheetFormat = {
  csv: "csv",
  xlsx: "xlsx",
  xls: "xls",
} as const
export type SheetFormat = (typeof SheetFormat)[keyof typeof SheetFormat]

type ReadSheetOptions = {
  /** A CSV's delimiter; by default the comma, semicolon, tab or pipe that splits its first lines most evenly. */
  delimiter?: string
}

/**
 * Reads a CSV, an Excel workbook (`.xlsx`) or a legacy one (`.xls`) into sheets of text. The workbook readers load
 * on first use. Rejects with a `SheetReadError` when the file is damaged, encrypted or isn't what `format` says.
 */
async function readSheetBook(
  bytes: Uint8Array<ArrayBuffer>,
  format: SheetFormat,
  options: ReadSheetOptions = {},
): Promise<SheetBook> {
  if (format === SheetFormat.csv) return readCsvBook(bytes, options.delimiter)
  if (format === SheetFormat.xlsx) return (await import("@/lib/sheet-xlsx")).readXlsxBook(bytes)
  return (await import("@/lib/sheet-xls")).readXlsBook(bytes)
}

export { readSheetBook, SheetReadError }
export type { ReadSheetOptions, SheetBook, SheetGrid }
