import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isBoolean, isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { isActive, matchesFilter, matchesSearch, valueAt } from "../services/memory-query.ts"

/** What a metric computes over the matching rows' `field`; `count` counts rows (or, with a field, its set values). */
export const Aggregate = { count: "count", sum: "sum", avg: "avg", min: "min", max: "max" } as const
export type Aggregate = (typeof Aggregate)[keyof typeof Aggregate]

/** A series' step, in UTC: a week starts on Monday. */
export const TimeBucket = { day: "day", week: "week", month: "month" } as const
export type TimeBucket = (typeof TimeBucket)[keyof typeof TimeBucket]

/** A time window over a row's date field: `from` included, `to` left out, both ISO instants. */
export type AggregateRange = { field: string; from: string; to: string }

/** What to compute, as the URL's `aggregate` parameter carries it: everything but the filter and the search. */
export type AggregateSpec = {
  aggregate: Aggregate
  /** The numeric field; `count` without one counts rows. */
  field?: string | undefined
  groupBy?: string | undefined
  bucket?: { field: string; unit: TimeBucket } | undefined
  range?: AggregateRange | undefined
}

/**
 * What `ResourceService.aggregate` computes: one value over the rows that match `filter` and `search` (and fall in
 * `range`), with a value per `groupBy` value or per `bucket` of a date field beside it.
 */
export type AggregateQuery<F = Record<string, unknown>> = AggregateSpec & { filter: F; search?: string | undefined }

export type AggregateGroup = { group: string; value: number | null }

/** `bucket` is the step's first day, `2026-12-01`. */
export type AggregatePoint = { bucket: string; value: number | null }

/** `null` where there is nothing to average or compare: no rows, or none with a value. */
export type AggregateResult = {
  value: number | null
  /** The rows it read. */
  count: number
  groups?: readonly AggregateGroup[] | undefined
  series?: readonly AggregatePoint[] | undefined
  /** The client read only the first rows of a larger set (`listAll`'s cap). */
  truncated?: boolean | undefined
}

const aggregates = valuesOf(Aggregate)
const buckets = valuesOf(TimeBucket)
const day = 86_400_000

function timeOf(value: unknown): number | undefined {
  if (value instanceof Date) return value.getTime()
  if (!isString(value) && !isNumber(value)) return undefined
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? undefined : time
}

function numberOf(value: unknown): number | undefined {
  if (isNumber(value)) return Number.isFinite(value) ? value : undefined
  if (isString(value) && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

/** The first instant of the step that holds `time`, in UTC. */
export function bucketStart(time: number, unit: TimeBucket): number {
  const date = new Date(time)
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  if (unit === TimeBucket.day) return midnight
  if (unit === TimeBucket.week) return midnight - ((date.getUTCDay() + 6) % 7) * day
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}

function nextBucket(start: number, unit: TimeBucket): number {
  if (unit === TimeBucket.day) return start + day
  if (unit === TimeBucket.week) return start + 7 * day
  const date = new Date(start)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1)
}

const bucketKey = (time: number) => new Date(time).toISOString().slice(0, 10)

function reduce(aggregate: Aggregate, values: readonly number[]): number | null {
  if (aggregate === Aggregate.sum) return values.reduce((total, value) => total + value, 0)
  if (values.length === 0) return null
  if (aggregate === Aggregate.min) return Math.min(...values)
  if (aggregate === Aggregate.max) return Math.max(...values)
  return values.reduce((total, value) => total + value, 0) / values.length
}

function inRange(row: unknown, range: AggregateRange | undefined): boolean {
  if (!range) return true
  const time = timeOf(valueAt(row, range.field))
  const from = timeOf(range.from)
  const to = timeOf(range.to)
  return time !== undefined && (from === undefined || time >= from) && (to === undefined || time < to)
}

function valueOf<F>(query: AggregateQuery<F>, rows: readonly unknown[]): number | null {
  const field = query.field
  if (query.aggregate === Aggregate.count)
    return field === undefined ? rows.length : rows.filter((row) => isActive(valueAt(row, field))).length
  if (field === undefined) return null
  const values = rows.flatMap((row) => {
    const value = numberOf(valueAt(row, field))
    return value === undefined ? [] : [value]
  })
  return reduce(query.aggregate, values)
}

function groupsOf<F>(query: AggregateQuery<F>, rows: readonly unknown[], groupBy: string): AggregateGroup[] {
  const byKey = new Map<string, unknown[]>()
  for (const row of rows) {
    const raw = valueAt(row, groupBy)
    const key = isString(raw) ? raw : isNumber(raw) || isBoolean(raw) ? String(raw) : undefined
    if (key === undefined) continue
    byKey.set(key, [...(byKey.get(key) ?? []), row])
  }
  return [...byKey.keys()].toSorted().map((group) => ({ group, value: valueOf(query, byKey.get(group) ?? []) }))
}

function seriesOf<F>(query: AggregateQuery<F>, rows: readonly unknown[], bucket: AggregateQuery<F>["bucket"] & {}) {
  const byStart = new Map<number, unknown[]>()
  for (const row of rows) {
    const time = timeOf(valueAt(row, bucket.field))
    if (time === undefined) continue
    const start = bucketStart(time, bucket.unit)
    byStart.set(start, [...(byStart.get(start) ?? []), row])
  }
  const from = query.range ? timeOf(query.range.from) : undefined
  const to = query.range ? timeOf(query.range.to) : undefined
  const starts = new Set(byStart.keys())
  if (from !== undefined && to !== undefined)
    for (let start = bucketStart(from, bucket.unit); start < to; start = nextBucket(start, bucket.unit))
      starts.add(start)
  return [...starts]
    .toSorted((left, right) => left - right)
    .map((start) => ({ bucket: bucketKey(start), value: valueOf(query, byStart.get(start) ?? []) }))
}

/**
 * The aggregate over rows in memory, as a server computes it: for a service without `aggregate` (the client reads
 * the rows and computes it), for `memoryService` and for a backend of your own.
 */
export function aggregateRows<F>(rows: readonly unknown[], query: AggregateQuery<F>): AggregateResult {
  const matched = rows.filter(
    (row) => matchesFilter(row, query.filter) && matchesSearch(row, query.search) && inRange(row, query.range),
  )
  const groupBy = query.groupBy
  const bucket = query.bucket
  return {
    value: valueOf(query, matched),
    count: matched.length,
    ...(groupBy === undefined ? {} : { groups: groupsOf(query, matched, groupBy) }),
    ...(bucket === undefined ? {} : { series: seriesOf(query, matched, bucket) }),
  }
}

function rangeOf(value: unknown): AggregateRange | undefined {
  if (!isRecord(value) || !isString(value.field) || !isString(value.from) || !isString(value.to)) return undefined
  return { field: value.field, from: value.from, to: value.to }
}

/** Reads the `aggregate` parameter `restService` writes; `undefined` for anything else. */
export function parseAggregateSpec(raw: string): AggregateSpec | undefined {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (!isRecord(value) || !isOneOf(aggregates, value.fn)) return undefined
  const field = isString(value.field) ? value.field : undefined
  const groupBy = isString(value.groupBy) ? value.groupBy : undefined
  const bucket =
    isRecord(value.bucket) && isString(value.bucket.field) && isOneOf(buckets, value.bucket.unit)
      ? { field: value.bucket.field, unit: value.bucket.unit }
      : undefined
  const range = rangeOf(value.range)
  return {
    aggregate: value.fn,
    ...(field === undefined ? {} : { field }),
    ...(groupBy === undefined ? {} : { groupBy }),
    ...(bucket === undefined ? {} : { bucket }),
    ...(range === undefined ? {} : { range }),
  }
}

/** The `aggregate` parameter for a query: `{"fn":"sum","field":"total"}`. */
export function aggregateParam(query: AggregateSpec): string {
  return JSON.stringify({
    fn: query.aggregate,
    ...(query.field === undefined ? {} : { field: query.field }),
    ...(query.groupBy === undefined ? {} : { groupBy: query.groupBy }),
    ...(query.bucket === undefined ? {} : { bucket: query.bucket }),
    ...(query.range === undefined ? {} : { range: query.range }),
  })
}

const isGroup = (value: unknown): value is AggregateGroup =>
  isRecord(value) && isString(value.group) && (isNumber(value.value) || value.value === null)

const isPoint = (value: unknown): value is AggregatePoint =>
  isRecord(value) && isString(value.bucket) && (isNumber(value.value) || value.value === null)

/** An answer from the server, checked: a body that isn't one fails as a server error. */
export function readAggregateResult(raw: unknown): AggregateResult {
  if (!isRecord(raw) || !(isNumber(raw.value) || raw.value === null) || !isNumber(raw.count))
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.server, "The aggregate endpoint didn't answer with a value."),
    )
  const groups = Array.isArray(raw.groups) ? raw.groups.filter(isGroup) : undefined
  const series = Array.isArray(raw.series) ? raw.series.filter(isPoint) : undefined
  return {
    value: raw.value,
    count: raw.count,
    ...(groups === undefined ? {} : { groups }),
    ...(series === undefined ? {} : { series }),
    ...(raw.truncated === true ? { truncated: true } : {}),
  }
}
