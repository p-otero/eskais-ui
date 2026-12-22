import type { Page, Query } from "../core/contracts.ts"
import { pathsOf } from "../resource/column-paths.ts"
import type { RelationContext } from "../resource/relations.ts"
import { isBoolean, isNumber, isString } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { deniedDecision, type DeniedDecision } from "../core/decision.ts"
import type { Resource } from "../resource/resource.ts"

export type CsvColumn<T> = {
  key: string
  label: string
  format?: (row: T) => string
}

export function cellText(value: unknown): string {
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

/** One RFC 4180 line, without its line end. */
export function csvLine(cells: readonly string[]): string {
  return cells.map(escapeCell).join(",")
}

/** RFC 4180, with CRLF line ends. */
export function toCsv<T>(rows: readonly T[], columns: readonly CsvColumn<T>[]): string {
  const header = csvLine(columns.map((column) => column.label))
  const lines = rows.map((row) =>
    csvLine(columns.map((column) => (column.format ? column.format(row) : cellText(valueAt(row, column.key))))),
  )
  return [header, ...lines].join("\r\n")
}

export type ExportQuery<F> = Omit<Query<F>, "position" | "size">

export type CsvExportOptions<T> = {
  columns: readonly CsvColumn<T>[]
  context: RelationContext
  /** The relations to read with each page. Default: the columns' keys. */
  paths?: readonly string[]
  /** Default 500. */
  pageSize?: number
  onProgress?: (done: number, total: number | undefined) => void
}

export type ExportPage<T> = { items: readonly T[]; total: number | undefined }

/** Each page of `query` in turn, until the last; `size` is capped at the service's `maxPageSize`. */
export async function* exportPages<T, F>(
  list: (query: Query<F>) => Promise<Page<T>>,
  query: ExportQuery<F>,
  size: number,
): AsyncGenerator<ExportPage<T>, void, undefined> {
  let read = 0
  let total: number | undefined
  for (let page = 1; ; page += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Perf: one page at a time, not to flood the server
    const result = await list({ ...query, size, position: { page } })
    total = result.total ?? total
    read += result.items.length
    yield { items: result.items, total }
    const more = result.hasMore ?? (total === undefined ? result.items.length === size : read < total)
    if (!more || result.items.length === 0) return
  }
}

export function exportPageSize(service: { capabilities: { maxPageSize?: number | undefined } }, size = 500): number {
  return Math.min(size, service.capabilities.maxPageSize ?? Number.POSITIVE_INFINITY)
}

export async function readExportRows<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: Omit<CsvExportOptions<T>, "columns"> & {
    columns: readonly { key: string; reads?: readonly string[] }[]
    limit?: number
  },
  tooLarge: (count: number, limit: number) => string,
): Promise<T[] | DeniedDecision> {
  const limit = options.limit ?? resource.exportLimit
  const paths = options.paths ?? pathsOf(options.columns)
  const rows: T[] = []
  const pages = exportPages(
    (page: Query<F>) => resource.listWith(page, options.context, paths),
    query,
    exportPageSize(resource.service, options.pageSize),
  )
  for await (const page of pages) {
    if (page.total !== undefined && page.total > limit) return deniedDecision(tooLarge(page.total, limit))
    rows.push(...page.items)
    options.onProgress?.(rows.length, page.total)
    if (rows.length > limit) return deniedDecision(tooLarge(rows.length, limit))
  }
  return rows
}

/** Reads up to the resource's `exportLimit`; over it, answers with a refusal before reading the rest. */
export async function exportCsv<T, Id, F>(
  resource: Resource<T, Id, F>,
  query: ExportQuery<F>,
  options: CsvExportOptions<T>,
  tooLarge: (count: number, limit: number) => string,
): Promise<string | DeniedDecision> {
  const rows = await readExportRows(resource, query, options, tooLarge)
  return Array.isArray(rows) ? toCsv(rows, options.columns) : rows
}
