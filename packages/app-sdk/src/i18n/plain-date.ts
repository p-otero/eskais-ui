import { isNumber, isString } from "../core/guards.ts"

/** A calendar day as `YYYY-MM-DD`, with no time and no zone: a due date, a birthday, a booking's day. */
export type PlainDate = string

export type PlainDates = {
  /** A real day of the calendar written as `YYYY-MM-DD`: `"2026-02-30"` isn't one. */
  is(value: unknown): value is PlainDate
  /** The day itself, or the day of an ISO date-time (`2026-12-06T10:00:00Z`) as written; `undefined` otherwise. */
  parse(raw: unknown): PlainDate | undefined
  /** The day an instant falls on in `timeZone` (an IANA zone, default `UTC`). */
  of(value: Date | number | string, timeZone?: string): PlainDate
  /** Today in `timeZone` (default `UTC`); `now` is the instant to read, `Date.now()` by default. */
  today(timeZone?: string, now?: Date | number): PlainDate
  /** `days` later, or earlier when negative. */
  add(day: PlainDate, days: number): PlainDate
  /** 0 for Sunday to 6 for Saturday, as `Date.getDay`. */
  weekday(day: PlainDate): number
  /** Negative when `to` comes first. */
  daysBetween(from: PlainDate, to: PlainDate): number
  /** For `sort`: earlier days first. */
  compare(a: PlainDate, b: PlainDate): number
  /** Midnight UTC of the day, to format with `Intl` in `UTC`. */
  toUtc(day: PlainDate): number
}

const shape = /^(\d{4})-(\d{2})-(\d{2})$/u
const dayLength = 86_400_000

function utcOf(day: PlainDate): number {
  const [, year, month, date] = shape.exec(day) ?? []
  if (year === undefined || month === undefined || date === undefined)
    throw new RangeError(`"${day}" isn't a calendar day written as YYYY-MM-DD.`)
  return Date.UTC(Number(year), Number(month) - 1, Number(date))
}

function fromUtc(time: number): PlainDate {
  return new Date(time).toISOString().slice(0, 10)
}

const zoneDays = new Map<string, Intl.DateTimeFormat>()

function zoneDay(timeZone: string) {
  const known = zoneDays.get(timeZone)
  if (known) return known
  const made = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
  zoneDays.set(timeZone, made)
  return made
}

function isPlainDate(value: unknown): value is PlainDate {
  if (!isString(value)) return false
  const [, year, month, date] = shape.exec(value) ?? []
  if (year === undefined || month === undefined || date === undefined) return false
  return fromUtc(Date.UTC(Number(year), Number(month) - 1, Number(date))) === value
}

function dayOf(value: Date | number | string, timeZone = "UTC"): PlainDate {
  const time = value instanceof Date ? value.getTime() : isNumber(value) ? value : new Date(value).getTime()
  return zoneDay(timeZone).format(time)
}

/**
 * Calendar days as `YYYY-MM-DD` strings, computed in UTC so they never move a day with the runtime's or the viewer's
 * zone. Pair with `fmt.day` to show one.
 */
export const plainDate: PlainDates = {
  is: isPlainDate,
  parse(raw) {
    if (!isString(raw)) return undefined
    const text = raw.trim()
    const day = text.slice(0, 10)
    return isPlainDate(day) && (text.length === 10 || text[10] === "T") ? day : undefined
  },
  of: dayOf,
  today: (timeZone = "UTC", now = Date.now()) => dayOf(now, timeZone),
  add: (day, days) => fromUtc(utcOf(day) + Math.trunc(days) * dayLength),
  weekday: (day) => new Date(utcOf(day)).getUTCDay(),
  daysBetween: (from, to) => Math.round((utcOf(to) - utcOf(from)) / dayLength),
  compare: (a, b) => utcOf(a) - utcOf(b),
  toUtc: utcOf,
}
