/** A calendar day without a time or a zone: `2026-12-10`. */
type PlainDay = string

/** A time of day: minutes since midnight, `"09:30"`, or an instant (a `Date` or an ISO string) read in a time zone. */
type TimeOfDay = number | string | Date

/** Minutes since midnight, end exclusive. */
type MinuteSpan = { start: number; end: number }

const minutesPerDay = 24 * 60
const minuteMs = 60_000
const dayMs = minutesPerDay * minuteMs

const plainDayPattern = /^(\d{4})-(\d{2})-(\d{2})$/u
const timePattern = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/u

const pad = (value: number) => String(value).padStart(2, "0")

function utcOfDay(day: PlainDay): number | undefined {
  const match = plainDayPattern.exec(day)
  if (!match) return undefined
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Date(time).toISOString().startsWith(day) ? time : undefined
}

function isPlainDay(value: unknown): value is PlainDay {
  return typeof value === "string" && utcOfDay(value) !== undefined
}

function dayOfUtc(time: number): PlainDay {
  return new Date(time).toISOString().slice(0, 10)
}

/** The day `days` after `day`, or before it with a negative number. */
function addDays(day: PlainDay, days: number): PlainDay {
  const time = utcOfDay(day)
  if (time === undefined) throw new RangeError(`"${day}" isn't a day like 2026-12-10.`)
  return dayOfUtc(time + Math.trunc(days) * dayMs)
}

/** How many days `to` is after `from`, negative when it's before. */
function daysBetween(from: PlainDay, to: PlainDay): number {
  const start = utcOfDay(from)
  const end = utcOfDay(to)
  if (start === undefined) throw new RangeError(`"${from}" isn't a day like 2026-12-10.`)
  if (end === undefined) throw new RangeError(`"${to}" isn't a day like 2026-12-10.`)
  return Math.round((end - start) / dayMs)
}

/** `"09:30"` (or `"9:30"`, `"09:30:00"`) as minutes since midnight; `"24:00"` is the day's end. */
function parseTime(text: string): number | undefined {
  const match = timePattern.exec(text.trim())
  if (!match) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (minutes > 59 || hours > 24 || (hours === 24 && minutes > 0)) return undefined
  return hours * 60 + minutes
}

/** Minutes since midnight as `"09:30"`, the form agents and forms take. */
function timeText(minutes: number): string {
  const whole = Math.max(0, Math.min(minutesPerDay, Math.round(minutes)))
  return `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`
}

const zoneFormats = new Map<string, Intl.DateTimeFormat>()

function zoneFormat(timeZone: string | undefined) {
  const key = timeZone ?? ""
  let format = zoneFormats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
    zoneFormats.set(key, format)
  }
  return format
}

/** The day and the minutes since its midnight of an instant, on the clock of `timeZone` (the runtime's without it). */
function zonedTime(instant: Date | number, timeZone?: string): { day: PlainDay; minutes: number } {
  const parts: Record<string, number> = {}
  for (const part of zoneFormat(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value)
  }
  const { year = 1970, month = 1, day = 1, hour = 0, minute = 0 } = parts
  return { day: `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`, minutes: (hour % 24) * 60 + minute }
}

function instantTime(value: TimeOfDay): number | undefined {
  if (value instanceof Date) return value.getTime()
  if (typeof value !== "string" || parseTime(value) !== undefined) return undefined
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : time
}

/** A time of day as minutes since midnight: an instant is read on the clock of `timeZone`. */
function minutesOfDay(value: TimeOfDay, timeZone?: string): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value === "string") {
    const time = parseTime(value)
    if (time !== undefined) return time
  }
  const instant = instantTime(value)
  return instant === undefined ? undefined : zonedTime(instant, timeZone).minutes
}

function edgeOn(day: PlainDay, value: TimeOfDay, timeZone: string | undefined): number | undefined {
  const instant = instantTime(value)
  if (instant === undefined) return minutesOfDay(value, timeZone)
  const zoned = zonedTime(instant, timeZone)
  if (zoned.day < day) return -1
  if (zoned.day > day) return minutesPerDay + 1
  return zoned.minutes
}

/**
 * The part of `day` a booking from `start` to `end` takes, in minutes, or `null` when it misses the day. Instants are
 * read on the clock of `timeZone` and cut at the day's edges; times of day are on `day` itself.
 */
function spanOnDay(day: PlainDay, start: TimeOfDay, end: TimeOfDay, timeZone?: string): MinuteSpan | null {
  const from = edgeOn(day, start, timeZone)
  const to = edgeOn(day, end, timeZone)
  if (from === undefined || to === undefined) return null
  const span = { start: Math.max(0, from), end: Math.min(minutesPerDay, to) }
  return span.end > span.start ? span : null
}

/** The start of every slot of `step` minutes from `start` up to `end`. */
function slotTimes(start: number, end: number, step: number): number[] {
  if (!(step > 0)) throw new RangeError(`A slot takes a positive number of minutes, not ${String(step)}.`)
  const times: number[] = []
  for (let time = start; time < end; time += step) times.push(time)
  return times
}

/** Whether two spans share a minute; touching ends don't. */
function overlaps(a: MinuteSpan, b: MinuteSpan): boolean {
  return a.start < b.end && b.start < a.end
}

/** Whether `inner` lies within `outer`. */
function isInside(inner: MinuteSpan, outer: MinuteSpan): boolean {
  return inner.start >= outer.start && inner.end <= outer.end
}

/**
 * The instant, as an ISO string, of `minutes` past midnight of `day` on the clock of `timeZone` (the runtime's without
 * it): what a datetime field takes for a slot.
 */
function instantOf(day: PlainDay, minutes: number, timeZone?: string): string {
  const base = utcOfDay(day)
  if (base === undefined) throw new RangeError(`"${day}" isn't a day like 2026-12-10.`)
  const wall = base + minutes * minuteMs
  let guess = wall
  for (let pass = 0; pass < 2; pass += 1) {
    const zoned = zonedTime(guess, timeZone)
    const shown = (utcOfDay(zoned.day) ?? base) + zoned.minutes * minuteMs
    guess += wall - shown
  }
  return new Date(guess).toISOString()
}

const timeFormats = new Map<string, Intl.DateTimeFormat>()

/** A time of day for people, in `locale`'s clock: `9:30 AM`, `09:30`. */
function formatTime(minutes: number, locale?: string): string {
  const key = locale ?? ""
  let format = timeFormats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: "UTC" })
    timeFormats.set(key, format)
  }
  return format.format(Math.round(minutes) * minuteMs)
}

/** A day for people, in `locale`: `Thursday, December 10, 2026` by default. */
function formatDay(
  day: PlainDay,
  locale?: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: "full" },
): string {
  const time = utcOfDay(day)
  return time === undefined ? day : new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(time)
}

/**
 * Two instants as one range, with one space on each side of its dash: `14 – 20 Dec 2026`.
 *
 * @param format - Writes both ends.
 */
function formatDateRange(format: Intl.DateTimeFormat, start: number, end: number): string {
  // Workaround: ICU releases space a range differently ("14–20", "14 – 20", with thin spaces or plain ones), so a server's text wouldn't hydrate.
  return format
    .formatRange(start, end)
    .replaceAll(/\s*–\s*/gu, " – ")
    .replaceAll(/[\u2009\u202f]/gu, " ")
}

export {
  addDays,
  daysBetween,
  formatDateRange,
  formatDay,
  formatTime,
  instantOf,
  isInside,
  isPlainDay,
  minutesOfDay,
  minutesPerDay,
  overlaps,
  parseTime,
  slotTimes,
  spanOnDay,
  timeText,
  zonedTime,
}
export type { MinuteSpan, PlainDay, TimeOfDay }
