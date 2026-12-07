import { readCsvBook } from "@/lib/sheet-csv"
import { SheetReadError, type SheetBook, type SheetGrid } from "@/lib/sheet-types"

type SheetFormat = "csv" | "xlsx" | "xls"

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
  if (format === "csv") return readCsvBook(bytes, options.delimiter)
  if (format === "xlsx") return (await import("@/lib/sheet-xlsx")).readXlsxBook(bytes)
  return (await import("@/lib/sheet-xls")).readXlsBook(bytes)
}

export { readSheetBook, SheetReadError }
export type { ReadSheetOptions, SheetBook, SheetFormat, SheetGrid }
