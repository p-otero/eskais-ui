import type { ActionFieldDef } from "../action/action-fields.ts"
import { assumeType } from "../core/assume.ts"
import { FieldKind, ServiceErrorKind } from "../core/constants.ts"
import { toServiceError } from "../core/errors.ts"
import { isFunction, isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { plainDate, type PlainDate } from "../i18n/plain-date.ts"
import { defineValues } from "../values/values.ts"

/** How often a series repeats. */
export const RecurrenceFrequency = { daily: "daily", weekly: "weekly" } as const
export type RecurrenceFrequency = (typeof RecurrenceFrequency)[keyof typeof RecurrenceFrequency]

/** How a series ends: on a day (`until`) or after a number of dates (`count`). */
export const RecurrenceEnd = { until: "until", count: "count" } as const
export type RecurrenceEnd = (typeof RecurrenceEnd)[keyof typeof RecurrenceEnd]

/**
 * A repeating record, as a `FieldKind.recurrence` field holds it and the create body sends it: every `interval`
 * days or weeks from the record's own day, until a day (inclusive) or for `count` dates in all.
 */
export type Recurrence = {
  frequency: RecurrenceFrequency
  /** Default 1. */
  interval?: number | undefined
  until?: PlainDate | undefined
  count?: number | undefined
}

/** A series reads at most this many dates. */
export const recurrenceLimit = 366

const frequencies = valuesOf(RecurrenceFrequency)
const positive = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value > 0

/** A recurrence with a frequency and one end, or `undefined`: no series. */
export function recurrenceOf(raw: unknown): Recurrence | undefined {
  if (!isRecord(raw) || !isOneOf(frequencies, raw.frequency)) return undefined
  const until = plainDate.parse(raw.until)
  const count = positive(raw.count) ? raw.count : undefined
  if (until === undefined && count === undefined) return undefined
  return {
    frequency: raw.frequency,
    ...(positive(raw.interval) && raw.interval > 1 ? { interval: raw.interval } : {}),
    ...(until === undefined ? { count } : { until }),
  }
}

/**
 * The days of a series from `start` (a day, or an ISO date-time's day), the first included: by `count`, or up to
 * `until`, never more than `limit` (default `recurrenceLimit`). Empty for no recurrence or no readable start.
 */
export function recurrenceDates(start: unknown, rule: unknown, options: { limit?: number } = {}): PlainDate[] {
  const first = plainDate.parse(start)
  const recurrence = recurrenceOf(rule)
  if (first === undefined || recurrence === undefined) return []
  const step = (recurrence.interval ?? 1) * (recurrence.frequency === RecurrenceFrequency.weekly ? 7 : 1)
  const limit = Math.min(options.limit ?? recurrenceLimit, recurrence.count ?? Number.POSITIVE_INFINITY)
  const dates: PlainDate[] = []
  for (let day = first; dates.length < limit; day = plainDate.add(day, step)) {
    if (recurrence.until !== undefined && plainDate.compare(day, recurrence.until) > 0) break
    dates.push(day)
  }
  return dates
}

/** A date of a series the server can't take, and why when it says. */
export type SeriesConflict = { date: PlainDate; reason?: string | undefined }

function conflictOf(raw: unknown): SeriesConflict | undefined {
  const date = plainDate.parse(isRecord(raw) ? (raw.date ?? raw.day ?? raw.start ?? raw.at) : raw)
  if (date === undefined) return undefined
  const reason = isRecord(raw) ? [raw.reason, raw.message].find(isString) : undefined
  return { date, ...(reason === undefined ? {} : { reason }) }
}

/**
 * The taken dates of a series a create was refused for: a conflict (409) whose body (`ServiceError.cause`) holds
 * `conflicts` (or `conflictingDates`, `dates`) as days, ISO date-times or `{ date | start, reason }`. `undefined` for
 * any other failure.
 */
export function seriesConflictsOf(error: unknown): SeriesConflict[] | undefined {
  const failure = toServiceError(error)
  if (failure.kind !== ServiceErrorKind.conflict || !isRecord(failure.cause)) return undefined
  const body = failure.cause
  const list = [body.conflicts, body.conflictingDates, body.dates].find(Array.isArray)
  if (!list) return undefined
  const found = list.flatMap((entry: unknown) => conflictOf(entry) ?? [])
  return found.length > 0 ? found : undefined
}

/** What a series create answers: the records it made, and the dates it skipped. */
export type SeriesCreated<T> = { items: T[]; skipped: PlainDate[] }

/**
 * Reads a series create's answer, `{ items, skipped }` (or `created` for `items`); `undefined` for an answer that
 * is one record.
 */
export function seriesCreatedOf<T>(raw: unknown): SeriesCreated<T> | undefined {
  if (!isRecord(raw)) return undefined
  const items = [raw.items, raw.created].find(Array.isArray)
  if (!items || (!Array.isArray(raw.skipped) && raw.items === undefined)) return undefined
  const skipped = Array.isArray(raw.skipped)
    ? raw.skipped.flatMap((entry: unknown) => conflictOf(entry)?.date ?? [])
    : []
  // Workaround: the backend promises the records it made are the resource's; nothing here can check them.
  return { items: assumeType<T[]>(items), skipped }
}

/** How a create retries without its taken dates: the flag to send (default `skipConflicts: true`), or a function. */
export type SeriesSkip = string | ((body: Record<string, unknown>) => Record<string, unknown>)

/** A `FieldKind.recurrence` field's series: the field holding its first day, and how a retry skips taken dates. */
export type SeriesFieldOptions = {
  /** The field with the series' first day, for the dates the form shows. */
  start?: string
  skip?: SeriesSkip
}

/** The create body again, asking the server to leave the taken dates out. */
export function skipConflicts(body: Record<string, unknown>, skip: SeriesSkip = "skipConflicts") {
  return isFunction(skip) ? skip(body) : { ...body, [skip]: true }
}

/** Which records of a series an act reaches: this one, this and the ones after it, or the whole series. */
export const SeriesScope = { single: "single", following: "following", all: "all" } as const
export type SeriesScope = (typeof SeriesScope)[keyof typeof SeriesScope]

/** The scopes worded from the catalog's `series.scope.*`. */
export const seriesScopes = defineValues(SeriesScope, { messages: "series.scope" })

export type SeriesScopeFieldOptions<T> = {
  /** Shown only for a record that belongs to a series. */
  inSeries: (row: T) => boolean
  /** The scopes offered, in their order. Default `single` and `following`. */
  scopes?: readonly SeriesScope[]
}

/**
 * An action's input field that asks how far an act on one record of a series reaches ("This one only", "This and
 * following"), as radios, left out for a record not in a series: `fields: { scope: seriesScopeField({ inSeries }) }`.
 */
export function seriesScopeField<T>(options: SeriesScopeFieldOptions<T>): ActionFieldDef<T> {
  const scopes = options.scopes ?? [SeriesScope.single, SeriesScope.following]
  return {
    as: FieldKind.radio,
    values: defineValues(SeriesScope, { messages: "series.scope", order: scopes }),
    hidden: (_values, { row }) => row === undefined || !options.inSeries(row),
  }
}
