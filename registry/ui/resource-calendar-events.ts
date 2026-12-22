import { plainDate, type PlainDate, type Resource } from "@eskais/app-sdk"
import { recurrenceDates, recurrenceOf, valueAt } from "@eskais/app-sdk/blocks"
import { type Recurrence } from "@eskais/app-sdk/features"

import type { CalendarEvent } from "@/components/ui/event-calendar"
import { dayOfIso, minutesPerDay, wallZone } from "@/lib/recurrence-days"
import { formatRule, RecurrenceFrequency, RuleTimeKind, type RuleTime } from "@/lib/recurrence-rule"
import type { Tone } from "@/lib/tone"

/** Where a resource keeps an event's times, and what kind they are. */
type CalendarFields = {
  start: string
  end: string
  /** Its start and end are days (a date field), so it lasts all day. */
  allDay: boolean
  /** A `FieldKind.recurrence` field: a record with a rule there repeats on the calendar. */
  recurrence: string | undefined
}

type EventsOptions<T> = {
  fields: CalendarFields
  /** The first and last day shown. */
  from: PlainDate
  to: PlainDate
  timeZone: string
  tone: ((row: T) => Tone) | undefined
  /** A record that is one of a series the server stores one record per date for. */
  inSeries: ((row: T) => boolean) | undefined
  movable: (row: T) => boolean
  /** A record with a rule is one event that repeats (`recurrence`), each date changed through the series' scope. */
  series: boolean
}

/** The calendar's events, and the record each came from. */
type ResourceEvents<T> = { events: CalendarEvent[]; rowOf: ReadonlyMap<string, T> }

type Times = { start: string; end: string; first: PlainDate; last: PlainDate }

const wallFormats = new Map<string, Intl.DateTimeFormat>()

function wallFormatOf(timeZone: string) {
  const known = wallFormats.get(timeZone)
  if (known) return known
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
  wallFormats.set(timeZone, format)
  return format
}

/** An instant as the clock on the wall reads it in `timeZone`: its day and its time, like `09:30`. */
function wallTimeOf(instant: number, timeZone: string) {
  const parts = wallFormatOf(timeZone).formatToParts(instant)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? ""
  return { day: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` }
}

const instantOf = (value: unknown) => {
  if (value instanceof Date) return value.getTime()
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? undefined : time
}

function allDayTimes(start: unknown, end: unknown) {
  const [first, last] = [plainDate.parse(start), plainDate.parse(end)]
  if (first === undefined || last === undefined) return undefined
  return (days: number): Times => {
    const [from, to] = [plainDate.add(first, days), plainDate.add(last, days)]
    return { start: from, end: to, first: from, last: to }
  }
}

// Spec: a repeat keeps the wall time of the record, so a 9:00 meeting stays at 9:00 across daylight saving.
function timedTimes(start: unknown, end: unknown, timeZone: string) {
  const [from, to] = [instantOf(start), instantOf(end)]
  if (from === undefined || to === undefined) return undefined
  const [opens, closes] = [wallTimeOf(from, timeZone), wallTimeOf(to, timeZone)]
  return (days: number): Times => {
    const [first, last] = [plainDate.add(opens.day, days), plainDate.add(closes.day, days)]
    if (days === 0) return { start: new Date(from).toISOString(), end: new Date(to).toISOString(), first, last }
    return { start: `${first}T${opens.time}`, end: `${last}T${closes.time}`, first, last }
  }
}

const pick = ({ start, end }: Times) => ({ start, end })

function daysToRepeatsShown<T>(row: T, own: Times, { fields, from, to }: EventsOptions<T>): number[] | undefined {
  const rule = fields.recurrence === undefined ? undefined : recurrenceOf(valueAt(row, fields.recurrence))
  if (rule === undefined) return undefined
  const length = plainDate.daysBetween(own.first, own.last)
  return recurrenceDates(own.first, rule).flatMap((day) =>
    plainDate.add(day, length) >= from && day <= to ? [plainDate.daysBetween(own.first, day)] : [],
  )
}

const frequencyOf = { daily: RecurrenceFrequency.daily, weekly: RecurrenceFrequency.weekly } as const

function ruleLineOf(recurrence: Recurrence, allDay: boolean, timeZone: string) {
  const lastDay = recurrence.until === undefined ? undefined : dayOfIso(recurrence.until)
  const until: RuleTime | undefined =
    lastDay === undefined
      ? undefined
      : allDay
        ? { kind: RuleTimeKind.date, day: lastDay }
        : { kind: RuleTimeKind.utc, instant: wallZone(timeZone).instantOf((lastDay + 1) * minutesPerDay) - 1000 }
  return formatRule({
    frequency: frequencyOf[recurrence.frequency],
    interval: recurrence.interval ?? 1,
    ...(recurrence.count === undefined ? {} : { count: recurrence.count }),
    ...(until === undefined ? {} : { until }),
  })
}

/**
 * A resource's records as a calendar's events: each by its start and end fields, and a record with a recurrence rule
 * once for each of its dates within the days shown. Only the record's own date moves; the others follow its form.
 */
function eventsOfRows<T, Id, F>(
  resource: Resource<T, Id, F>,
  rows: readonly T[],
  options: EventsOptions<T>,
): ResourceEvents<T> {
  const { fields, timeZone } = options
  const events: CalendarEvent[] = []
  const rowOf = new Map<string, T>()
  for (const row of rows) {
    const [start, end] = [valueAt(row, fields.start), valueAt(row, fields.end)]
    const timesAt = fields.allDay ? allDayTimes(start, end) : timedTimes(start, end, timeZone)
    if (!timesAt) continue
    const id = resource.idKey(resource.idOf(row))
    const tone = options.tone?.(row)
    const rule = fields.recurrence === undefined ? undefined : recurrenceOf(valueAt(row, fields.recurrence))
    if (options.series && rule) {
      rowOf.set(id, row)
      events.push({
        id,
        title: resource.title(row),
        ...pick(timesAt(0)),
        timeZone,
        recurrence: [ruleLineOf(rule, fields.allDay, timeZone)],
        ...(tone === undefined ? {} : { tone }),
        ...(options.movable(row) ? {} : { locked: true }),
      })
      continue
    }
    const repeats = daysToRepeatsShown(row, timesAt(0), options)
    const inSeries = repeats !== undefined || options.inSeries?.(row) === true
    for (const days of repeats ?? [0]) {
      const times = timesAt(days)
      const key = days === 0 ? id : `${id}@${times.first}`
      rowOf.set(key, row)
      events.push({
        id: key,
        title: resource.title(row),
        start: times.start,
        end: times.end,
        timeZone,
        ...(tone === undefined ? {} : { tone }),
        ...(inSeries ? { repeats: true } : {}),
        ...(days === 0 && options.movable(row) ? {} : { locked: true }),
      })
    }
  }
  return { events, rowOf }
}

export { eventsOfRows, wallTimeOf }
export type { CalendarFields, ResourceEvents }
