import { ResourceAction } from "../core/constants.ts"
import type { CallContext, CheckContext, Page, Query, RunOptions } from "../core/contracts.ts"
import { isString } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed, unavailableError } from "../core/decision.ts"
import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { Job, JobRun } from "../jobs/job.ts"
import { hiddenWord, isColumnNameHidden, type RelatedReader } from "../resource/name-hidden.ts"
import { relatedTextOf } from "../resource/related-title.ts"
import { withSeenChildren } from "../resource/seen-record.ts"
import { showsTo, type FieldCan } from "../permissions/permissions.ts"
import { pathsOf } from "../resource/column-paths.ts"
import type { RelationContext } from "../resource/relations.ts"
import type { ResolvedColumn, Resource } from "../resource/resource-types.ts"
import { shownAmount } from "../money/amount.ts"
import { valueAt } from "../services/memory-query.ts"
import { cellText, exportPages, exportPageSize, type ExportPage, type ExportQuery } from "./csv.ts"
import type { ExportFormat } from "../core/constants.ts"
import { blobOf, exportBody, exportMediaType, type ExportBodyColumn, type ExportCell } from "./export-body.ts"

const english = { refusals: refusalsEn }

export const ExportOutcomeKind = { file: "file", link: "link", job: "job" } as const
export type ExportOutcomeKind = (typeof ExportOutcomeKind)[keyof typeof ExportOutcomeKind]

export type ExportColumnDef<T> = {
  key: string
  /** The resource's column label in the catalog, else its field's, else the key. */
  label?: Text
  /** What JSON keeps and Excel types; the row's value at `key` by default, an amount in minor units as people see it. */
  value?: (row: T) => unknown
  /** What CSV writes; an option's label, else `value` as text, by default. */
  format?: (row: T, locale: Locale | undefined) => string
  /** Whether the session may see the column, like a resource column's `can`: `({ has }) => has(Permission.x) || Hidden`. */
  can?: FieldCan | undefined
}

/** What a background export's job gets: enough for the server to make the same file with `stream`. */
export type ExportJobInput<F> = {
  export: string
  resource: string
  format: ExportFormat
  query: ExportQuery<F>
  columns: readonly string[]
  filename: string
  /** The language code the headers are worded in. */
  locale: string | undefined
}

export type ExportBackground<F> = {
  /** Started with an `ExportJobInput`: its `download` is the file. */
  job: Job<ExportJobInput<F>, unknown>
  /** An export of more rows runs as the job. Default 2 000. */
  over?: number
}

export type ExportFilenameContext = { format: ExportFormat; resource: string; /** `2026-12-12`. */ date: string }

export type ExportOptions<T, F> = {
  /** Default `<resource key>.export`. */
  id?: string
  /** The first is the default. */
  formats: readonly ExportFormat[]
  /** By key (`"customer.name"`) or with its own label and cells. Default: the resource's shown columns. */
  columns?: readonly (string | ExportColumnDef<T>)[]
  /** Default `<resource key>-<date>.<format>`. */
  filename?: string | ((context: ExportFilenameContext) => string)
  /** The most rows an export reads. Default the resource's `exportLimit`. */
  limit?: number
  /** Default 500. */
  pageSize?: number
  /** Exports over `over` rows start this job instead. */
  background?: ExportBackground<F>
  /**
   * The service exports on the server (its `export`): `run` answers the file, or the link or job it gives instead.
   * `restService` reads the list URL with `export` and `columns`, as the OpenAPI contract describes it.
   */
  server?: boolean
}

export type ExportColumn<T> = ExportBodyColumn<T> & {
  /** The resource's column it shows, when it is one. */
  column: ResolvedColumn<T> | undefined
  /** Its definition gives its own `value` or `format`, which a block's `cell` leaves as they are. */
  custom: boolean
}

export type ExportColumnsOptions = CheckContext & {
  locale?: Locale | undefined
  /** The view's shown columns, in their order; all the export's by default. */
  keys?: readonly string[] | undefined
}

export type ExportRunOptions<T> = RunOptions & {
  /** Default the first of `formats`. */
  format?: ExportFormat | undefined
  /** The view's shown columns, in their order; all the export's by default. */
  columns?: readonly string[] | undefined
  /** The headers' language; the app's by default. */
  locale?: Locale | undefined
  /** A cell of a block's own, for a column it shows: `undefined` keeps the export's. */
  cell?: ((column: ExportColumn<T>, row: T) => ExportCell | undefined) | undefined
  /** The `DataLayer`'s cache, to read related records from. */
  context?: Omit<RelationContext, "signal" | "session"> | undefined
  onProgress?: ((done: number, total: number | undefined) => void) | undefined
  /** The `notAllowed` wording for a refused permission. */
  notAllowed?: string | undefined
}

export type ExportStreamOptions<T, F> = ExportRunOptions<T> & {
  /** Reads one page: the resource's `listWith` by default; a route handler passes its own, scoped to the request. */
  list?: ((query: Query<F>, context: CallContext) => Promise<Page<T>>) | undefined
}

export type ExportFile = {
  kind: typeof ExportOutcomeKind.file
  file: Blob
  filename: string
  mediaType: string
  /** How many it holds, when the app made it. */
  rows?: number | undefined
}

export type ExportLink = { kind: typeof ExportOutcomeKind.link; url: string; filename: string; mediaType: string }

/** `run` is the `background` job's run; a service's own job has only its `id`. */
export type ExportJob = { kind: typeof ExportOutcomeKind.job; id: string; run: JobRun | undefined }

export type ExportOutcome = ExportFile | ExportLink | ExportJob

export type ExportStream = {
  body: ReadableStream<Uint8Array>
  filename: string
  mediaType: string
  total: number | undefined
}

export type Export<T, Id = unknown, F = unknown> = {
  readonly id: string
  readonly resource: Resource<T, Id, F>
  readonly options: ExportOptions<T, F>
  readonly formats: readonly ExportFormat[]
  readonly limit: number
  /** The resource's `export` permission. */
  check(context?: CheckContext): Decision
  checkFormat(format: ExportFormat): Decision
  /** Worded in `locale`, the ones the session may see, in the order of `keys`. */
  columns(options?: ExportColumnsOptions): ExportColumn<T>[]
  filename(format: ExportFormat, now?: Date): string
  /**
   * The file made here, the service's link or job with `server`, or the `background` job once there are more than
   * `over` rows. Rejects with an `ActionRefusedError` for a refused permission or format, or more rows than `limit`.
   */
  run(query: ExportQuery<F>, options?: ExportRunOptions<T>): Promise<ExportOutcome>
  /** The file as a stream, for a route handler or a job: reads the first page before it answers, to refuse the same. */
  stream(query: ExportQuery<F>, options?: ExportStreamOptions<T, F>): Promise<ExportStream>
}

// oxlint-disable-next-line typescript/no-explicit-any -- any export, whatever its row, id and filter
export type AnyExport = Export<any, any, any>

const defaultOver = 2000

const isoDay = (now: Date) =>
  `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`

function optionText<T>(column: ResolvedColumn<T> | undefined, raw: unknown): string | undefined {
  const options = column?.options
  if (!options) return undefined
  const label = (value: unknown) => options.find((option) => option.value === String(value))?.label ?? cellText(value)
  return Array.isArray(raw) ? raw.map(label).join(", ") : label(raw)
}

const hiddenTextOf = (value: unknown, locale: Locale | undefined) =>
  value === undefined || value === null || value === "" ? value : hiddenWord(locale)

function exportCell<T>(
  key: string,
  def: ExportColumnDef<T> | undefined,
  column: ResolvedColumn<T> | undefined,
  reader: RelatedReader,
) {
  const { locale, session } = reader
  // Security: a record that comes with the row holds fields the person may not see, so a relation writes its title.
  const relation = column?.relationPath === undefined ? column?.relation : undefined
  return (row: T): ExportCell => {
    if (relation !== undefined && def?.value === undefined) {
      const title = relatedTextOf(relation, row, reader)
      return { text: def?.format?.(row, locale) ?? title, value: title === "" ? null : title }
    }
    const own = column?.value === undefined ? valueAt(row, key) : column.value(row)
    const isHidden = def?.value === undefined && column !== undefined && isColumnNameHidden(column, session)
    const value = def?.value
      ? def.value(row)
      : isHidden
        ? hiddenTextOf(own, locale)
        : shownAmount(column ?? {}, own, row)
    const text = def?.format ? def.format(row, locale) : (optionText(column, value) ?? cellText(value))
    return { text, value }
  }
}

const tooLarge = (count: number, limit: number) => ownText(english, "refusals.exportTooLarge", { count, limit })

/**
 * An export of a resource's list, the current view's filter, search, sort and columns: CSV, Excel or JSON, made in the
 * browser, downloaded from the backend, or run as a job when it's large. Headers come from the catalogs.
 */
export function defineExport<T, Id, F>(resource: Resource<T, Id, F>, options: ExportOptions<T, F>): Export<T, Id, F> {
  if (options.formats.length === 0) throw new TypeError(`defineExport: "${resource.key}" names no format.`)
  const id = options.id ?? `${resource.key}.export`
  const formats = options.formats
  const limit = options.limit ?? resource.exportLimit

  function check(context: CheckContext = {}): Decision {
    return resource.check(ResourceAction.export, undefined, context)
  }

  function checkFormat(format: ExportFormat): Decision {
    return formats.includes(format)
      ? allowedDecision()
      : deniedDecision(ownText(english, "refusals.exportFormats", { formats: formats.join(", ") }))
  }

  function columns(given: ExportColumnsOptions = {}): ExportColumn<T>[] {
    const local = resource.in(given.locale)
    const resolved = local.columns()
    const byKey = new Map(resolved.map((column) => [column.key, column]))
    const defs = options.columns ?? resolved.filter((column) => !column.hidden).map((column) => column.key)
    const all = defs.flatMap((entry): ExportColumn<T>[] => {
      const def = isString(entry) ? undefined : entry
      const key = isString(entry) ? entry : entry.key
      // Security: a field the list leaves out still answers with its own `can`.
      const column = byKey.get(key) ?? local.columns([def?.value ? { key, value: def.value } : key])[0]
      if (!showsTo(def?.can ?? column?.can, given.session)) return []
      const label = resolveText(def?.label, given.locale) ?? column?.label ?? local.fieldLabel(key) ?? key
      const custom = def?.value !== undefined || def?.format !== undefined
      const written = exportCell(key, def, column, { session: given.session, locale: given.locale })
      const cell = custom ? written : (row: T) => written(withSeenChildren(resource, key, row, given.session))
      return [{ key, label, column, custom, cell }]
    })
    const keys = given.keys
    if (keys === undefined) return all
    const shown = new Map(all.map((column) => [column.key, column]))
    return keys.flatMap((key) => {
      const column = shown.get(key)
      return column ? [column] : []
    })
  }

  function filename(format: ExportFormat, now = new Date()) {
    const named = options.filename
    if (isString(named)) return named
    const date = isoDay(now)
    return named ? named({ format, resource: resource.key, date }) : `${resource.key}-${date}.${format}`
  }

  function demand(format: ExportFormat, given: ExportRunOptions<T>) {
    const allowed = [check({ session: given.session, notAllowed: given.notAllowed }), checkFormat(format)].find(
      (answer) => !isAllowed(answer),
    )
    if (allowed) throw unavailableError("export", allowed.reason)
  }

  function columnsFor(given: ExportRunOptions<T>) {
    const shown = columns({ locale: given.locale, session: given.session, keys: given.columns })
    const own = given.cell
    if (!own) return shown
    const cellOf = (column: ExportColumn<T>) => (row: T) => {
      const seen = column.custom ? row : withSeenChildren(resource, column.key, row, given.session)
      return own(column, seen) ?? column.cell(row)
    }
    return shown.map((column) => ({ ...column, cell: cellOf(column) }))
  }

  async function* pagesWithinLimit(
    first: ExportPage<T>,
    rest: AsyncGenerator<ExportPage<T>>,
    given: ExportRunOptions<T>,
  ) {
    let read = 0
    for (let page: ExportPage<T> | undefined = first; page;) {
      read += page.items.length
      if (read > limit) throw unavailableError("export", tooLarge(read, limit))
      given.onProgress?.(read, page.total)
      yield page.items
      // oxlint-disable-next-line no-await-in-loop -- Perf: one page at a time, not to flood the server
      const next = await rest.next()
      page = next.done === true ? undefined : next.value
    }
  }

  async function open(query: ExportQuery<F>, given: ExportStreamOptions<T, F>) {
    const format = given.format ?? formats[0]!
    demand(format, given)
    const shown = columnsFor(given)
    const context = { ...given.context, signal: given.signal ?? new AbortController().signal, session: given.session }
    const list =
      given.list ??
      ((page: Query<F>) =>
        resource.listWith(page, context, pathsOf(shown.map(({ key, column }) => ({ key, reads: column?.reads })))))
    const pages = exportPages(
      (page: Query<F>) => list(page, context),
      query,
      exportPageSize(resource.service, options.pageSize),
    )
    const first = await pages.next()
    const page: ExportPage<T> = first.done === true ? { items: [], total: 0 } : first.value
    if (page.total !== undefined && page.total > limit) {
      await pages.return()
      throw unavailableError("export", tooLarge(page.total, limit))
    }
    return { format, shown, pages, page }
  }

  async function stream(query: ExportQuery<F>, given: ExportStreamOptions<T, F> = {}): Promise<ExportStream> {
    const { format, shown, pages, page } = await open(query, given)
    return {
      body: exportBody(format, shown, pagesWithinLimit(page, pages, given), resource.in(given.locale).label(2)),
      filename: filename(format),
      mediaType: exportMediaType[format],
      total: page.total,
    }
  }

  async function onServer(query: ExportQuery<F>, format: ExportFormat, given: ExportRunOptions<T>) {
    const service = resource.service
    if (options.server !== true || !service.export) return undefined
    const result = await service.export(query, format, {
      signal: given.signal ?? new AbortController().signal,
      session: given.session,
      columns: columnsFor(given).map((column) => column.key),
    })
    if ("job" in result) return { kind: ExportOutcomeKind.job, id: result.job, run: undefined } satisfies ExportJob
    const named = { filename: filename(format), mediaType: exportMediaType[format] }
    if ("file" in result) return { kind: ExportOutcomeKind.file, file: result.file, ...named } satisfies ExportFile
    return { kind: ExportOutcomeKind.link, url: result.download, ...named } satisfies ExportLink
  }

  async function countOf(query: ExportQuery<F>, given: ExportRunOptions<T>) {
    const context = { signal: given.signal ?? new AbortController().signal, session: given.session }
    if (resource.service.count) return resource.service.count(query.filter, { ...context, search: query.search })
    const page = await resource.service.list({ ...query, size: 1, position: { page: 1 } }, context)
    return page.total
  }

  async function inBackground(query: ExportQuery<F>, format: ExportFormat, given: ExportRunOptions<T>) {
    const background = options.background
    if (!background) return undefined
    const total = await countOf(query, given)
    if (total === undefined || total <= (background.over ?? defaultOver)) return undefined
    if (total > limit) throw unavailableError("export", tooLarge(total, limit))
    const started = await background.job.start(
      {
        export: id,
        resource: resource.key,
        format,
        query,
        columns: columnsFor(given).map((column) => column.key),
        filename: filename(format),
        locale: given.locale?.code,
      },
      { session: given.session, signal: given.signal, errors: given.errors },
    )
    return { kind: ExportOutcomeKind.job, id: started.key, run: started } satisfies ExportJob
  }

  async function run(query: ExportQuery<F>, given: ExportRunOptions<T> = {}): Promise<ExportOutcome> {
    const format = given.format ?? formats[0]!
    demand(format, given)
    const job = await inBackground(query, format, given)
    if (job) return job
    const served = await onServer(query, format, given)
    if (served) return served
    let rows = 0
    const made = await stream(query, {
      ...given,
      format,
      onProgress: (done, total) => {
        rows = done
        given.onProgress?.(done, total)
      },
    })
    const file = await blobOf(made.body, made.mediaType)
    return { kind: ExportOutcomeKind.file, file, filename: made.filename, mediaType: made.mediaType, rows }
  }

  return { id, resource, options, formats, limit, check, checkFormat, columns, filename, run, stream }
}
