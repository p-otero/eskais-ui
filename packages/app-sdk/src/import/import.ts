import {
  FieldKind,
  FileFormat,
  FormStage,
  ImportMode,
  JsonType,
  RelationKind,
  ServiceErrorKind,
} from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { Locale } from "../i18n/locale.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { isNumber, isObject, isRecord, isString } from "../core/guards.ts"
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

const Saved = { created: "created", updated: "updated" } as const
type Saved = (typeof Saved)[keyof typeof Saved]

export type ImportChunkResult = { ok: number; failed: { index: number; error: ServiceError }[] }

export type ImportOptions<T> = {
  /** The files it takes: CSV and `.xlsx` by default. The `.xlsx` reader loads on the first workbook read. */
  formats?: readonly FileFormat[]
  /** Other names a column may have, to a field: `{ "E-mail": "email" }`. */
  match?: Readonly<Record<string, string>>
  /** `ImportMode.create` (default) adds every row; `ImportMode.upsert` updates the record whose `key` matches. */
  mode?: ImportMode
  /** The natural key for `ImportMode.upsert`, like `email`. */
  key?: string
  /** Rows per batch. Default 100. */
  chunk?: number
  /** The fields a file may fill; the create form's by default. */
  fields?: readonly string[]
  /** Saves one batch your way (a bulk endpoint); by default each row is created through the service. */
  run?: (rows: Partial<T>[], context: CallContext) => Promise<ImportChunkResult>
}

/** Which field each column goes to, by the column's header; `undefined` leaves the column out. */
export type ImportMapping = Readonly<Record<string, string | undefined>>

export type ImportIssue = { field: string; message: string }

/** A row read and checked: its line in the file (the header is line 1), its values and what's wrong with them. */
/**
 * A row read and checked: its line in the file (the header is line 1), its values, what's wrong with them, and the
 * titles of the records its relation fields point at (`{ countryId: "España" }`).
 */
export type ImportRow<T> = {
  line: number
  values: Partial<T>
  issues: readonly ImportIssue[]
  titles?: Readonly<Record<string, string>>
}

export type ImportCheckOptions = {
  /** The text of a schema issue, in the app's language; the schema's own message by default. */
  describe?: (issue: StandardIssue, values: unknown) => string
  /** The text for an id no related record has. */
  missing?: (id: string) => string
  /** Reads the related records, one `getMany` per relation; without it, relation ids aren't checked. */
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
  /** Stopped by the signal: the rows after the batch that was running weren't sent. */
  cancelled: boolean
}

export type ImportRunOptions = CallContext & { onProgress?: (done: number, total: number) => void }

export type Import<T, Id = unknown, F = unknown> = {
  readonly resource: Resource<T, Id, F>
  readonly options: ImportOptions<T>
  readonly formats: readonly FileFormat[]
  readonly mode: ImportMode
  /** Whether a file of this format can be read. */
  checkFormat(format: FileFormat): Allowed
  /** The fields rows go to, labelled in `locale`. */
  fields(locale?: Locale): ResolvedField<T>[]
  read(text: string): CsvTable
  /**
   * Reads a CSV or `.xlsx` file, a workbook's `sheet` (the first by default). Rejects with a `FileReadError` when the
   * file is damaged or isn't what its name says, and with a refusal's reason when this import doesn't take its format.
   */
  readFile(file: Blob & { name?: string }, options?: ReadFileOptions): Promise<ImportFile>
  /** The `accept` of a file input for `formats`: extensions and media types. */
  accept: readonly string[]
  /** Pairs columns with fields by key, label and `match`, ignoring case, accents and punctuation. */
  match(header: readonly string[], locale?: Locale): ImportMapping
  /** The rows as records of the fields they go to, each text turned into the field's type. */
  recordsOf(table: CsvTable, mapping: ImportMapping): Record<string, unknown>[]
  /** Checks records against the resource's create schema; `firstLine` numbers them (2 under a header). */
  check(records: readonly unknown[], firstLine?: number, options?: ImportCheckOptions): Promise<ImportPreview<T>>
  /** Saves the rows in batches, reporting progress, and stops between batches once `signal` aborts. */
  run(rows: readonly ImportRow<T>[], options: ImportRunOptions): Promise<ImportSummary>
  /** The invalid rows as CSV, with a column that says what's wrong, to fix and import again. */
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

function convert<T>(field: ResolvedField<T>, text: string): unknown {
  const value = text.trim()
  if (value === "") return undefined
  const list = field.multiple || field.kind === FieldKind.tags || field.valueType === JsonType.array
  if (list)
    return value
      .split(/[;|,]/u)
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "")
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
  return value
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

/** Rows that don't pass, in a sentence: how many, and the first three with their fields. */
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

/**
 * Declares how a resource imports rows: read a CSV file, pair its columns with fields, check every row with the
 * resource's create schema, and save the valid ones in batches, with progress and cancellation (the `signal`).
 */
export function defineImport<T, Id, F>(resource: Resource<T, Id, F>, options: ImportOptions<T> = {}): Import<T, Id, F> {
  const formats = options.formats ?? [FileFormat.csv, FileFormat.xlsx]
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

  return {
    resource,
    options,
    formats,
    mode,
    checkFormat(format) {
      return formats.includes(format) ? true : refuse(`this import takes ${formats.join(", ")} files`)
    },
    fields,
    read: (text) => parseCsv(text),
    async readFile(file, reading) {
      const named = fileFormatOf(file)
      if (named !== undefined && !formats.includes(named))
        throw new FileReadError(`this import takes ${formats.join(", ")} files`)
      const read = await readImportFile(file, reading)
      if (!formats.includes(read.format)) throw new FileReadError(`this import takes ${formats.join(", ")} files`)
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
      const schema = formSchemaOf(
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
    async run(rows, { onProgress, ...context }) {
      const failed: { line: number; error: ServiceError }[] = []
      const summary = { total: rows.length, created: 0, updated: 0, failed }
      let done = 0
      onProgress?.(0, rows.length)
      for (let start = 0; start < rows.length; start += chunk) {
        if (context.signal.aborted) return { ...summary, cancelled: true }
        const batch = rows.slice(start, start + chunk)
        if (options.run) {
          try {
            // Perf: one batch at a time, so a large file doesn't flood the server.
            // oxlint-disable-next-line no-await-in-loop -- each batch waits for the one before, by design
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
          // oxlint-disable-next-line no-await-in-loop -- each batch waits for the one before, by design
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
