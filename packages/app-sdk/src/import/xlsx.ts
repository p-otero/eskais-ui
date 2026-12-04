import { FileFormat } from "../core/constants.ts"
import { isString } from "../core/guards.ts"
import { bytesOf, FileReadError, isZip } from "../files/bytes.ts"
import { parseCsv, type CsvTable } from "./csv-parse.ts"
import type { XlsxBook } from "./xlsx-read.ts"

export type { XlsxBook }

/** A file read for an import: its format, the table of the chosen sheet, and every sheet's name (none for CSV). */
export type ImportFile = {
  format: FileFormat
  table: CsvTable
  sheets: readonly string[]
  sheet: string | undefined
}

export type ReadFileOptions = {
  /** For a workbook, the sheet by name or position; the first by default. */
  sheet?: string | number
}

const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** A file's format from its name, its type and, for a file without either, its first bytes. */
export function fileFormatOf(file: { name?: string; type?: string }): FileFormat | undefined {
  const name = file.name?.toLowerCase() ?? ""
  if (name.endsWith(".xlsx") || file.type === xlsxType) return FileFormat.xlsx
  if (
    name.endsWith(".csv") ||
    name.endsWith(".tsv") ||
    name.endsWith(".txt") ||
    file.type?.startsWith("text/") === true
  )
    return FileFormat.csv
  return undefined
}

/**
 * Reads an `.xlsx` workbook's bytes. The reader loads on the first call (`import()`), so an app that only reads CSV
 * never downloads it.
 */
export async function readXlsx(input: Uint8Array<ArrayBuffer> | ArrayBuffer | Blob): Promise<XlsxBook> {
  const bytes = ArrayBuffer.isView(input)
    ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    : input instanceof Blob
      ? await bytesOf(input)
      : new Uint8Array(input)
  const reader = await import("./xlsx-read.ts")
  return reader.readXlsx(bytes)
}

/** Reads a CSV or `.xlsx` file into a table; rejects when the file isn't what its name says or is damaged. */
export async function readImportFile(
  file: Blob & { name?: string },
  options: ReadFileOptions = {},
): Promise<ImportFile> {
  const bytes = await bytesOf(file)
  const zipped = isZip(bytes)
  const format = zipped ? FileFormat.xlsx : (fileFormatOf(file) ?? FileFormat.csv)
  if (format === FileFormat.csv)
    return { format, table: parseCsv(new TextDecoder().decode(bytes)), sheets: [], sheet: undefined }
  if (!zipped) throw new FileReadError("it isn't an Excel workbook")
  const book = await readXlsx(bytes)
  const which = options.sheet ?? 0
  const sheet = isString(which) ? which : book.sheets[which]
  return { format, table: book.table(which), sheets: book.sheets, sheet }
}
