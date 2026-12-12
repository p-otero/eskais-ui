import { ExportFormat } from "../core/constants.ts"
import { isBoolean, isNumber } from "../core/guards.ts"
import { csvLine } from "./csv.ts"
import { xlsxMediaType } from "../files/media-type.ts"
import { toXlsx } from "./xlsx.ts"

/** The params a list URL names an export with: `?export=csv&columns=number,total`. */
export const exportParams: { readonly format: string; readonly columns: string } = {
  format: "export",
  columns: "columns",
}

/** `text` is what CSV writes; `value` what JSON keeps and what Excel types (a number, a boolean, a `Date`). */
export type ExportCell = { text: string; value: unknown }

export type ExportBodyColumn<T> = { key: string; label: string; cell(row: T): ExportCell }

export const exportMediaType = {
  [ExportFormat.csv]: "text/csv;charset=utf-8",
  [ExportFormat.xlsx]: xlsxMediaType,
  [ExportFormat.json]: "application/json;charset=utf-8",
} as const satisfies Record<ExportFormat, string>

const encoder = new TextEncoder()

const typed = (cell: ExportCell): unknown =>
  isNumber(cell.value) || isBoolean(cell.value) || cell.value instanceof Date ? cell.value : cell.text

function jsonRow<T>(row: T, columns: readonly ExportBodyColumn<T>[]) {
  return JSON.stringify(Object.fromEntries(columns.map((column) => [column.key, column.cell(row).value ?? null])))
}

async function workbook<T>(
  rows: AsyncIterable<readonly T[]>,
  columns: readonly ExportBodyColumn<T>[],
  sheet: string | undefined,
): Promise<Uint8Array> {
  const all: T[] = []
  for await (const page of rows) all.push(...page)
  const sheetColumns = columns.map((column) => ({
    key: column.key,
    label: column.label,
    format: (row: T) => column.cell(row).text,
    value: (row: T) => typed(column.cell(row)),
  }))
  const file = await toXlsx(all, sheetColumns, sheet === undefined ? {} : { sheet })
  return new Uint8Array(await file.arrayBuffer())
}

/**
 * The file as a stream: CSV and JSON a page at a time as `rows` gives them, a workbook once every row is read. An error
 * from `rows` errors the stream.
 */
export function exportBody<T>(
  format: ExportFormat,
  columns: readonly ExportBodyColumn<T>[],
  rows: AsyncIterable<readonly T[]>,
  sheet?: string,
): ReadableStream<Uint8Array> {
  if (format === ExportFormat.xlsx)
    return new ReadableStream({
      async start(controller) {
        controller.enqueue(await workbook(rows, columns, sheet))
        controller.close()
      },
    })
  const pages = rows[Symbol.asyncIterator]()
  let started = false
  let first = true
  return new ReadableStream({
    async pull(controller) {
      if (!started) {
        started = true
        controller.enqueue(
          encoder.encode(format === ExportFormat.csv ? csvLine(columns.map((column) => column.label)) : "["),
        )
        return
      }
      const next = await pages.next()
      if (next.done === true) {
        if (format === ExportFormat.json) controller.enqueue(encoder.encode("]"))
        controller.close()
        return
      }
      if (next.value.length === 0) return
      const lines =
        format === ExportFormat.csv
          ? next.value.map((row) => `\r\n${csvLine(columns.map((column) => column.cell(row).text))}`)
          : next.value.map((row, index) => `${first && index === 0 ? "" : ","}${jsonRow(row, columns)}`)
      first = false
      controller.enqueue(encoder.encode(lines.join("")))
    },
    async cancel() {
      await pages.return?.()
    },
  })
}

/** Reads a stream to its end, into one `Blob`. */
export async function blobOf(stream: ReadableStream<Uint8Array>, type: string): Promise<Blob> {
  const reader = stream.getReader()
  const parts: BlobPart[] = []
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- a stream reads one chunk at a time
    const chunk = await reader.read()
    if (chunk.done) break
    parts.push(new Uint8Array(chunk.value))
  }
  return new Blob(parts, { type })
}
