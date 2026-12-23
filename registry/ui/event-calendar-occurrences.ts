import { isPlainDay } from "@/components/ui/day-schedule-time"
import { dayNumber, minuteMs, minutesPerDay, type ZoneClock, type ZoneDay } from "@/components/ui/event-calendar-clock"
import { isoDay } from "@/lib/recurrence-days"
import type { WallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import { parseRecurrence, type RecurrenceSet } from "@/lib/recurrence-rule"

/** The part of an event the series reads: kept loose so the index and the series don't import each other. */
type SeriesSource = {
  id: string
  recurrence?: readonly string[] | undefined
  timeZone?: string | undefined
}

/** A series as the calendar reads it once: its rule, its zone, its first date as a wall time and how long each lasts. */
type CalendarSeries<Event extends SeriesSource = SeriesSource> = {
  event: Event
  set: RecurrenceSet
  allDay: boolean
  clock: ZoneClock
  zone: WallZone
  /** The first date: a wall time, a day's midnight when it lasts all day. */
  start: number
  /** Wall minutes from a date's start to its end; days less one for an all-day series. */
  length: number
}

const zoneOfClock = (clock: ZoneClock): WallZone => ({
  timeZone: clock.timeZone,
  wallOf: (instant) => Math.floor(instant / minuteMs) + clock.offsetAt(instant),
  instantOf: (wall) => {
    const day = Math.floor(wall / minutesPerDay)
    return clock.instantAt(day, wall - day * minutesPerDay)
  },
})

const zonesOfClocks = new WeakMap<ZoneClock, WallZone>()

function wallZoneOf(clock: ZoneClock) {
  let zone = zonesOfClocks.get(clock)
  if (!zone) {
    zone = zoneOfClock(clock)
    zonesOfClocks.set(clock, zone)
  }
  return zone
}

/** A series' first date and length, from its event's times as numbers. `undefined` for lines it can't read. */
function readSeries<Event extends SeriesSource>(
  event: Event,
  times: { allDay: boolean; start: number; end: number },
  clock: ZoneClock,
): CalendarSeries<Event> | undefined {
  if (!event.recurrence?.length) return undefined
  let set: RecurrenceSet
  try {
    set = parseRecurrence(event.recurrence)
  } catch {
    return undefined
  }
  if (!set.rule && set.rdates.length === 0) return undefined
  const zone = wallZoneOf(clock)
  if (times.allDay) {
    return {
      event,
      set,
      allDay: true,
      clock,
      zone,
      start: times.start * minutesPerDay,
      length: times.end - times.start,
    }
  }
  const start = zone.wallOf(times.start)
  return { event, set, allDay: false, clock, zone, start, length: Math.max(0, zone.wallOf(times.end) - start) }
}

const compact = (wall: number) => {
  const day = Math.floor(wall / minutesPerDay)
  const minutes = wall - day * minutesPerDay
  const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}${String(minutes % 60).padStart(2, "0")}`
  return `${isoDay(day).replaceAll("-", "")}T${time}`
}

/** A date's id: its series' and its first time, like `standup@20261216T0900`, or `@20261216` all day. */
const occurrenceId = ({ event, allDay }: CalendarSeries, wall: number) =>
  `${event.id}@${allDay ? isoDay(Math.floor(wall / minutesPerDay)).replaceAll("-", "") : compact(wall)}`

const stampPattern = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?$/u

/** The series' id and the date's wall time an id names, or `undefined` when it isn't a date's id. */
function parseOccurrenceId(id: string) {
  const at = id.lastIndexOf("@")
  const match = at < 0 ? null : stampPattern.exec(id.slice(at + 1))
  if (!match) return undefined
  const day = dayNumber(`${match[1]!}-${match[2]!}-${match[3]!}`)
  if (Number.isNaN(day)) return undefined
  const minutes = match[4] === undefined ? 0 : Number(match[4]) * 60 + Number(match[5])
  return { seriesId: id.slice(0, at), wall: day * minutesPerDay + minutes }
}

/** A date's start and end as the index holds them: instants, or day numbers when it lasts all day. */
function timesOfOccurrence({ allDay, length, zone }: CalendarSeries, wall: number) {
  if (allDay) {
    const day = Math.floor(wall / minutesPerDay)
    return { start: day, end: day + length }
  }
  const start = zone.instantOf(wall)
  return { start, end: Math.max(start, zone.instantOf(wall + length)) }
}

/** The wall times of a series' dates that reach into `days`. */
function wallsWithin(series: CalendarSeries, days: readonly ZoneDay[]) {
  const [first, last] = [days[0], days.at(-1)]
  if (!first || !last) return []
  const { allDay, length, zone, set, start } = series
  const from = allDay ? (first.day - length) * minutesPerDay : zone.wallOf(first.start) - length
  const to = allDay ? (last.day + 1) * minutesPerDay : zone.wallOf(last.end) + 1
  return occurrencesOf(set, start, { from, to, zone })
}

/** Whether a wall time is one of the series' dates. */
const isOccurrence = (series: CalendarSeries, wall: number) =>
  occurrencesOf(series.set, series.start, { from: wall, to: wall + 1, zone: series.zone }).length > 0

/** The wall time an override's `originalStart` names on its series' zone. */
function originalWall(originalStart: unknown, series: CalendarSeries): number | undefined {
  if (typeof originalStart === "string" && isPlainDay(originalStart)) return dayNumber(originalStart) * minutesPerDay
  const instant =
    originalStart instanceof Date
      ? originalStart.getTime()
      : typeof originalStart === "number"
        ? originalStart
        : typeof originalStart === "string"
          ? Date.parse(originalStart)
          : Number.NaN
  return Number.isNaN(instant) ? undefined : series.zone.wallOf(instant)
}

/** A date's original start as an app stores it: its day, or an ISO instant. */
const originalStartOf = (series: CalendarSeries, wall: number) =>
  series.allDay ? isoDay(Math.floor(wall / minutesPerDay)) : new Date(series.zone.instantOf(wall)).toISOString()

export {
  isOccurrence,
  occurrenceId,
  originalStartOf,
  originalWall,
  parseOccurrenceId,
  readSeries,
  timesOfOccurrence,
  wallsWithin,
  wallZoneOf,
}
export type { CalendarSeries, SeriesSource }
