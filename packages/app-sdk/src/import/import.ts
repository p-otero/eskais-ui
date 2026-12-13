import {
  FieldKind,
  FileFormat,
  FormStage,
  ImportMode,
  JsonType,
  RelationKind,
  ResourceAction,
  ServiceErrorKind,
} from "../core/constants.ts"
import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import type { CallContext } from "../core/contracts.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { isFunction, isNumber, isObject, isRecord, isString } from "../core/guards.ts"
import { FileReadError } from "../files/bytes.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { toCsv } from "../export/csv.ts"
import { formSchemaOf } from "../resource/form-schema.ts"
import type { ResolvedField, Resource } from "../resource/resource.ts"
import { issuePath, validate, type StandardIssue } from "../resource/schema.ts"
import { resolveRelations, type RelationContext } from "../resource/relations.ts"
import { valueAt } from "../services/memory-query.ts"
import { parseCsv, type CsvTable } from "./csv-parse.ts"
import { fileFormatOf, readImportFile, type ImportFile, type ReadFileOptions } from "./xlsx.ts"
import {
  commitOnServer,
  dryRunOnServer,
  type ImportDryRun,
  type ImportRowAction,
  type ServerImport,
} from "./server-import.ts"

const Saved = { created: "created", updated: "updated" } as const
type Saved = (typeof Saved)[keyof typeof Saved]

export type ImportChunkResult = { ok: number; failed: { index: number; error: ServiceError }[] }

export type ImportOptions<T> = {
  /** CSV and `.xlsx` by default. The `.xlsx` reader loads on the first workbook read. */
  formats?: readonly FileFormat[]
  /** Other headers a column may have, to its field: `{ "E-mail": "email" }`. */
  match?: Readonly<Record<string, string>>
  /** Default `ImportMode.create`. `upsert` updates the record whose `key` matches. */
  mode?: ImportMode
  key?: string
  /** Rows per batch. Default 100. */
  chunk?: number
  /** The create form's fields by default. */
  fields?: readonly string[]
  /** Saves one batch; by default each row is created through the service. */
  run?: (rows: Partial<T>[], context: CallContext) => Promise<ImportChunkResult>
  /** A server that checks the file in a dry run, then saves it whole: `run` then commits, `dryRun` checks. */
  server?: ServerImport<T>
  /**
   * Checks each row against the create schema in the browser. Default true. `false` leaves every row to the server's
   * dry run: an upsert whose update rows carry only the fields they change.
   */
  localCheck?: boolean
}

/** By header; `undefined` leaves the column out. */
export type ImportMapping = Readonly<Record<string, string | undefined>>

export type ImportIssue = { field: string; message: string }

/** `line` counts the header as line 1. `titles` has the titles of the records its relation fields point at. */
export type ImportRow<T> = {
  line: number
  values: Partial<T>
  issues: readonly ImportIssue[]
  titles?: Readonly<Record<string, string>>
  /** What the server's dry run said saving the row would do. */
  action?: ImportRowAction
}

export type ImportCheckOptions = {
  /** The schema's own message by default. */
  describe?: (issue: StandardIssue, values: unknown) => string
  missing?: (id: string) => string
  /** One `getMany` per relation; without it, relation ids aren't checked. */
  context?: RelationContext
}

export type ImportPreview<T> = {
  rows: readonly ImportRow<T>[]
  valid: readonly ImportRow<T>[]
  invalid: readonly ImportRow<T>[]
}

export type ImportSummary = {
  total: number
  created: number
  updated: number
  failed: readonly { line: number; error: ServiceError }[]
  /** The rows after the batch that was running weren't sent. */
  cancelled: boolean
}

/** A call's context with its own signal when none is given. */
export type ImportCallOptions = Omit<CallContext, "signal"> & { signal?: AbortSignal | undefined }

export type ImportRunOptions = ImportCallOptions & {
  onProgress?: (done: number, total: number) => void
  /** Records the import as one entry, with how many rows it had: the `DataLayer`'s `audit`. */
  audit?: Audit | undefined
}

const callContextOf = ({ signal, ...rest }: ImportCallOptions): CallContext => ({
  ...rest,
  signal: signal ?? new AbortController().signal,
})

export type Import<T, Id = unknown, F = unknown> = {
  readonly resource: Resource<T, Id, F>
  readonly options: ImportOptions<T>
  readonly formats: readonly FileFormat[]
  readonly mode: ImportMode
  checkFormat(format: FileFormat): Allowed
  /** In the app's language unless given a `locale`. */
  fields(locale?: Locale): ResolvedField<T>[]
  read(text: string): CsvTable
  /**
   * The first sheet by default. Rejects with a `FileReadError` when the file is damaged or isn't what its name says,
   * and with a refusal's reason when this import doesn't take its format.
   */
  readFile(file: Blob & { name?: string }, options?: ReadFileOptions): Promise<ImportFile>
  accept: readonly string[]
  /** By key, label and `match`, ignoring case, accents and punctuation. */
  match(header: readonly string[], locale?: Locale): ImportMapping
  /** Each text turned into its field's type. */
  recordsOf(table: CsvTable, mapping: ImportMapping): Record<string, unknown>[]
  /** Against the create schema; `firstLine` defaults to 2, under a header. */
  check(records: readonly unknown[], firstLine?: number, options?: ImportCheckOptions): Promise<ImportPreview<T>>
  /** Stops between batches once `signal` aborts; with `server`, commits every row in one call. */
  run(rows: readonly ImportRow<T>[], options?: ImportRunOptions): Promise<ImportSummary>
  /** With `server`, its dry run over the valid rows, joined to the preview; without, the preview as it is. */
  dryRun(preview: ImportPreview<T>, options?: ImportCallOptions): Promise<ImportDryRun<T>>
  errorsCsv(invalid: readonly ImportRow<T>[], errorColumn: string, lineColumn: string): string
}

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "")

const acceptOf: Readonly<Record<FileFormat, readonly string[]>> = {
  [FileFormat.csv]: [".csv", "text/csv"],
  [FileFormat.xlsx]: [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
}

const truthy = new Set(["true", "1", "yes", "y", "si", "x", "on"])
const falsy = new Set(["false", "0", "no", "n", "off"])

const optionValue = <T>(field: ResolvedField<T>, text: string) => {
  const options = isFunction(field.options) ? [] : (field.options ?? [])
  if (options.some((option) => option.value === text)) return text
  return options.find((option) => plain(option.label) === plain(text))?.value ?? text
}

function convert<T>(field: ResolvedField<T>, text: string): unknown {
  const value = text.trim()
  if (value === "") return undefined
  const list = field.multiple || field.kind === FieldKind.tags || field.valueType === JsonType.array
  if (list)
    return value
      .split(/[;|,]/u)
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
      .map((entry) => optionValue(field, entry))
  const numeric =
    field.valueType === JsonType.number ||
    (field.kind === FieldKind.resource && /^-?\d+$/u.test(value)) ||
    field.valueType === JsonType.integer ||
    field.kind === FieldKind.number ||
    field.kind === FieldKind.currency
  if (numeric) {
    const number = Number(value.replace(/\s/gu, ""))
    return Number.isNaN(number) ? value : number
  }
  if (field.valueType === JsonType.boolean || field.kind === FieldKind.switch || field.kind === FieldKind.checkbox) {
    const word = plain(value)
    return truthy.has(word) ? true : falsy.has(word) ? false : value
  }
  return optionValue(field, value)
}

async function settleChunk<T>(rows: readonly ImportRow<T>[], save: (row: ImportRow<T>) => Promise<Saved>) {
  return Promise.all(
    rows.map(async (row) => {
      try {
        return { line: row.line, outcome: { ok: true as const, value: await save(row) } }
      } catch (error) {
        return { line: row.line, outcome: { ok: false as const, error } }
      }
    }),
  )
}

/** How many, and the first three with their fields. */
export function invalidRowsText(invalid: readonly ImportRow<unknown>[]) {
  const first = invalid
    .slice(0, 3)
    .map(
      (row) =>
        `row ${String(row.line)} (${row.issues.map((issue) => (issue.field === "" ? issue.message : `${issue.field}: ${issue.message}`)).join(", ")})`,
    )
  const count = invalid.length === 1 ? "1 row isn't valid" : `${String(invalid.length)} rows aren't valid`
  return `${count}: ${first.join("; ")}`
}

export function defineImport<T, Id, F>(resource: Resource<T, Id, F>, options: ImportOptions<T> = {}): Import<T, Id, F> {
  const formats = options.formats ?? [FileFormat.csv, FileFormat.xlsx]
  const wrongFormat = () => packageText("refusals.importFormats", { formats: formats.join(", ") })
  const mode = options.mode ?? ImportMode.create
  const chunk = Math.max(1, options.chunk ?? 100)
  const fields = (locale?: Locale) => {
    const all = resource
      .in(locale)
      .fields(FormStage.create)
      .filter((field) => !field.readOnly(undefined))
    return options.fields ? all.filter((field) => options.fields?.includes(field.key) === true) : all
  }

  async function saveRow(row: ImportRow<T>, context: CallContext): Promise<Saved> {
    if (mode === ImportMode.upsert && options.key !== undefined) {
      const keyValue = valueAt(row.values, options.key)
      if (keyValue !== undefined) {
        const found = await resource.service.list(
          {
            filter: resource.filterOf({ [options.key]: keyValue }),
            sort: [],
            size: 1,
            position: { page: 1 },
          },
          context,
        )
        const existing = found.items[0]
        if (existing !== undefined) {
          await resource.service.update(resource.idOf(existing), row.values, {
            ...context,
            version: resource.service.versionOf?.(existing),
          })
          return Saved.updated
        }
      }
    }
    await resource.service.create(row.values, context)
    return Saved.created
  }

  const save = async (
    rows: readonly ImportRow<T>[],
    { onProgress, ...given }: Omit<ImportRunOptions, "audit">,
  ): Promise<ImportSummary> => {
    const context = callContextOf(given)
    if (options.server) return commitOnServer(options.server, rows, { ...context, onProgress })
    const failed: { line: number; error: ServiceError }[] = []
    const summary = { total: rows.length, created: 0, updated: 0, failed }
    let done = 0
    onProgress?.(0, rows.length)
    for (let start = 0; start < rows.length; start += chunk) {
      if (context.signal.aborted) return { ...summary, cancelled: true }
      const batch = rows.slice(start, start + chunk)
      if (options.run) {
        try {
          // oxlint-disable-next-line no-await-in-loop -- Perf: one batch at a time, not to flood the server
          const result = await options.run(
            batch.map((row) => row.values),
            context,
          )
          summary.created += result.ok
          for (const failure of result.failed)
            summary.failed.push({ line: batch[failure.index]?.line ?? 0, error: failure.error })
        } catch (error) {
          const failure = toServiceError(error)
          if (failure.kind === ServiceErrorKind.aborted) return { ...summary, cancelled: true }
          for (const row of batch) summary.failed.push({ line: row.line, error: failure })
        }
      } else {
        // oxlint-disable-next-line no-await-in-loop -- Perf: one batch at a time, not to flood the server
        const outcomes = await settleChunk(batch, (row) => saveRow(row, context))
        for (const { outcome, line } of outcomes) {
          if (outcome.ok) summary[outcome.value] += 1
          else summary.failed.push({ line, error: toServiceError(outcome.error) })
        }
      }
      done += batch.length
      onProgress?.(done, rows.length)
    }
    return { ...summary, cancelled: context.signal.aborted && done < rows.length }
  }

  return {
    resource,
    options,
    formats,
    mode,
    checkFormat(format) {
      return formats.includes(format) ? true : refuse(wrongFormat())
    },
    fields,
    read: (text) => parseCsv(text),
    async readFile(file, reading) {
      const named = fileFormatOf(file)
      if (named !== undefined && !formats.includes(named)) throw new FileReadError(wrongFormat())
      const read = await readImportFile(file, reading)
      if (!formats.includes(read.format)) throw new FileReadError(wrongFormat())
      return read
    },
    accept: formats.flatMap((format) => acceptOf[format]),
    match(header, locale) {
      const aliases = new Map(Object.entries(options.match ?? {}).map(([name, key]) => [plain(name), key]))
      const known = fields(locale)
      const taken = new Set<string>()
      return Object.fromEntries(
        header.map((name) => {
          const wanted = plain(name)
          const key =
            aliases.get(wanted) ??
            known.find((field) => plain(field.key) === wanted || plain(field.label) === wanted)?.key
          if (key === undefined || taken.has(key)) return [name, undefined]
          taken.add(key)
          return [name, key]
        }),
      )
    },
    recordsOf(table, mapping) {
      const byKey = new Map(fields().map((field) => [field.key, field]))
      return table.rows.map((cells) => {
        const record: Record<string, unknown> = {}
        for (const [index, name] of table.header.entries()) {
          const key = mapping[name]
          const field = key === undefined ? undefined : byKey.get(key)
          if (key === undefined || field === undefined) continue
          const value = convert(field, cells[index] ?? "")
          if (value !== undefined) record[key] = value
        }
        return record
      })
    },
    async check(records, firstLine = 2, checking = {}) {
      const describe = checking.describe ?? ((issue: StandardIssue) => issue.message)
      const schema =
        options.localCheck === false
          ? undefined
          : formSchemaOf(
              resource,
              FormStage.create,
              fields().map((field) => field.key),
            )
      const checked = await Promise.all(
        records.map(async (record, index): Promise<ImportRow<T>> => {
          const line = index + firstLine
          if (!isRecord(record)) return { line, values: {}, issues: [{ field: "", message: "not a record" }] }
          if (!schema) return { line, values: resource.inputOf(record), issues: [] }
          const result = await validate(schema, record)
          if (result.issues === undefined) return { line, values: resource.inputOf(result.value), issues: [] }
          const issues = result.issues.map((issue) => ({ field: issuePath(issue), message: describe(issue, record) }))
          return { line, values: resource.inputOf(record), issues }
        }),
      )
      const rows = checking.context
        ? await withRelated(fields(), checked, checking.context, checking.missing ?? ((id) => `no record ${id}`))
        : checked
      return {
        rows,
        valid: rows.filter((row) => row.issues.length === 0),
        invalid: rows.filter((row) => row.issues.length > 0),
      }
    },
    dryRun: async (preview, given = {}) =>
      options.server ? dryRunOnServer(options.server, preview, callContextOf(given)) : preview,
    run(rows, { audit, ...given } = {}) {
      const entry = {
        session: given.session,
        resource: resource.key,
        operation: ResourceAction.import,
        input: { rows: rows.length },
      }
      return audited(audit, entry, () => save(rows, given), { wait: false })
    },
    errorsCsv(invalid, errorColumn, lineColumn) {
      const keys = [...new Set(invalid.flatMap((row) => Object.keys(isRecord(row.values) ? row.values : {})))]
      return toCsv(invalid, [
        { key: "line", label: lineColumn, format: (row) => String(row.line) },
        ...keys.map((key) => ({ key, label: key, format: (row: ImportRow<T>) => cellOf(valueAt(row.values, key)) })),
        {
          key: "issues",
          label: errorColumn,
          format: (row) =>
            row.issues
              .map((issue) => (issue.field === "" ? issue.message : `${issue.field}: ${issue.message}`))
              .join("; "),
        },
      ])
    },
  }
}

async function withRelated<T>(
  fields: readonly ResolvedField<T>[],
  rows: readonly ImportRow<T>[],
  context: RelationContext,
  missing: (id: string) => string,
): Promise<ImportRow<T>[]> {
  const related = fields.flatMap((field) => {
    const pointer = field.kind === FieldKind.resource ? (field.relation?.target ?? field.resource) : undefined
    const target = pointer?.()
    return target ? [{ key: field.key, target }] : []
  })
  const found = await Promise.all(
    related.map(async ({ key, target }) => {
      const ids = [...new Set(rows.flatMap((row) => idsAt(row.values, key)))]
      if (ids.length === 0) return { key, target, records: new Map<string, unknown>() }
      const records = await resolveRelations(
        { relations: { related: { kind: RelationKind.manyToMany, target: () => target, key } } },
        [{ [key]: ids }],
        ["related"],
        context,
      )
      const list: unknown = isRecord(records[0]) ? records[0].related : undefined
      const byId = new Map<string, unknown>()
      for (const record of Array.isArray(list) ? list : []) byId.set(target.idKey(target.idOf(record)), record)
      return { key, target, records: byId }
    }),
  )
  return rows.map((row) => {
    const issues = [...row.issues]
    const titles: Record<string, string> = {}
    for (const { key, target, records } of found) {
      for (const id of idsAt(row.values, key)) {
        const record = records.get(id)
        if (record === undefined) issues.push({ field: key, message: missing(id) })
        else titles[key] = titles[key] === undefined ? target.title(record) : `${titles[key]}, ${target.title(record)}`
      }
    }
    return { ...row, issues, ...(Object.keys(titles).length > 0 ? { titles } : {}) }
  })
}

function idsAt(values: unknown, key: string): string[] {
  const raw = valueAt(values, key)
  const list: readonly unknown[] = Array.isArray(raw) ? raw : [raw]
  return list.flatMap((entry) => (isString(entry) || isNumber(entry) ? [String(entry)] : []))
}

function cellOf(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (Array.isArray(value)) return value.map(cellOf).join(", ")
  return isObject(value) ? JSON.stringify(value) : String(value)
}
