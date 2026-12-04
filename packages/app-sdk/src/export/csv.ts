import type { Query } from "../core/contracts.ts"
import type { RelationContext } from "../resource/relations.ts"
import { isBoolean, isNumber, isString } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { isRefusal, refuse, type Refusal } from "../core/refusal.ts"
import type { Resource } from "../resource/resource.ts"

export type CsvColumn<T> = {
  key: string
  label: string
  format?: (row: T) => string
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (isString(value)) return value
  if (isNumber(value) || isBoolean(value)) return String(value)
  if (Array.isArray(value)) return value.map(cellText).join(", ")
  if (value instanceof Date) return value.toISOString()
  return JSON.stringify(value)
}

const needsQuotes = /[",\r\n]/u
// Security: a cell starting with these runs as a formula in spreadsheet apps (CSV injection), so it gets a quote first.
const formulaStart = /^[=+\-@\t\r]/u

function escapeCell(text: string) {
  const safe = formulaStart.test(text) ? `'${text}` : text
  return needsQuotes.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** Rows as CSV, with a header of the columns' labels and CRLF line ends (RFC 4180). */
export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const header = columns.map((column) => escapeCell(column.label)).join(",")
  const lines = rows.map((row) =>
    columns
      .map((column) => escapeCell(column.format ? column.format(row) : cellText(valueAt(row, column.key))))
      .join(","),
  )
  return [header, ...lines].join("\r\n")
}

/** What an export reads: a list's query without its page. */
export type ExportQuery<F> = Omit<Query<F>, "position" | "size">

export type CsvExportOptions<T> = {
  columns: readonly CsvColumn<T>[]
  context: RelationContext
  /** The relations the columns reach (`customer.name`), read in batches with each page. Default: the columns' keys. */
  paths?: readonly string[]
  /** Rows per request. Default 500. */
  pageSize?: number
  onProgress?: (done: number, total: number | undefined) => void
}

/**
 * Reads what a query matches for an export, page after page, up to the resource's `exportLimit`. Over the limit it
 * answers with a refusal before reading the rest: a server export (`service.export`) is needed then.
 */
export async function readExportRows<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: Omit<CsvExportOptions<T>, "columns"> & { columns: readonly { key: string }[] },
  tooLarge: (count: number, limit: number) => string,
): Promise<T[] | Refusal> {
  const limit = resource.exportLimit
  const size = Math.min(options.pageSize ?? 500, resource.service.capabilities.maxPageSize ?? Number.POSITIVE_INFINITY)
  const rows: T[] = []
  let page = 1
  let total: number | undefined
  for (;;) {
    // Perf: pages are read one after another, so a large export doesn't flood the server.
    // oxlint-disable-next-line no-await-in-loop -- each page waits for the one before, by design
    const result = await resource.listWith(
      { ...query, size, position: { page } },
      options.context,
      options.paths ?? options.columns.map((column) => column.key),
    )
    total = result.total ?? total
    if (total !== undefined && total > limit) return refuse(tooLarge(total, limit))
    rows.push(...result.items)
    options.onProgress?.(rows.length, total)
    if (rows.length > limit) return refuse(tooLarge(rows.length, limit))
    const more = result.hasMore ?? (total === undefined ? result.items.length === size : rows.length < total)
    if (!more || result.items.length === 0) break
    page += 1
  }
  return rows
}

/**
 * Exports what a query matches as CSV in the browser, page after page, up to the resource's `exportLimit`. Over the
 * limit it answers with a refusal before reading the rest: a server export (`service.export`) is needed then.
 */
export async function exportCsv<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: CsvExportOptions<T>,
  tooLarge: (count: number, limit: number) => string,
): Promise<string | Refusal> {
  const rows = await readExportRows(resource, query, options, tooLarge)
  return isRefusal(rows) ? rows : toCsv(rows, options.columns)
}
