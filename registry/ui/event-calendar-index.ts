import { isPlainDay, type PlainDay } from "@/components/ui/day-schedule-time"
import { clockOf, dayMs, dayNumber, type ZoneClock, type ZoneDay } from "@/components/ui/event-calendar-clock"
import {
  isOccurrence,
  occurrenceId,
  originalWall,
  parseOccurrenceId,
  readSeries,
  timesOfOccurrence,
  wallsWithin,
  type CalendarSeries,
} from "@/components/ui/event-calendar-occurrences"
import type { Tone } from "@/lib/tone"

/**
 * When an event starts or ends: a day (`"2026-12-16"`) for one that lasts all day, an instant (a `Date`, ms, or an
 * ISO string with its offset), or a wall time without one (`"2026-12-16T09:00"`), read on the event's `timeZone`,
 * else the calendar's.
 */
type CalendarTime = PlainDay | Date | number

type CalendarEvent = {
  id: string
  title: string
  start: CalendarTime
  /** Of an all-day event, its last day, included. */
  end: CalendarTime
  tone?: Tone
  /** Where it was planned, like `America/New_York`: its wall times are read there, and its details say the time there. */
  timeZone?: string
  /** A line under the title in its details, like a place. */
  description?: string
  /** One of a series: it shows a repeat mark. */
  repeats?: boolean
  /**
   * Makes it a series: RFC 5545 lines, as Google Calendar's `recurrence` holds them (`RRULE:FREQ=WEEKLY;BYDAY=TU`,
   * `EXDATE;TZID=Europe/Madrid:20261222T090000`). `start` and `end` are its first date's; the calendar shows the dates
   * of the days on screen, each with its own id, and asks which of them a change reaches.
   */
  recurrence?: readonly string[]
  /** For a date of a series changed on its own: the series' id. Its date in the series stops showing. */
  seriesId?: string
  /** And the start that date had in the series: a day, or an instant. */
  originalStart?: CalendarTime
  /** Stays where it is: no one moves, resizes or removes it. */
  locked?: boolean
}

/** An event with its times as numbers: instants in ms, or the first and last day's numbers when it lasts all day. */
type IndexedEvent = {
  event: CalendarEvent
  allDay: boolean
  start: number
  end: number
  /** For a date of a series: the series, and the wall time the date has in it. */
  occurrence?: { series: CalendarSeries<CalendarEvent>; wall: number }
}

type EventIndex = {
  /** By start; all-day events apart. */
  timed: readonly IndexedEvent[]
  allDay: readonly IndexedEvent[]
  /** The longest timed event, in ms: how far before a range to look for one that reaches into it. */
  longest: number
  /** An event by its id, a date of a series too. */
  find: (id: string) => IndexedEvent | undefined
  series: readonly CalendarSeries<CalendarEvent>[]
  /** The dates of a series changed on their own: events with its id as `seriesId`. */
  changedOf: (seriesId: string) => readonly CalendarEvent[]
  /** The same index with the dates of its series that reach into `days`. */
  within: (days: readonly ZoneDay[]) => EventIndex
}

const floatingTime = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/u

/** An instant in ms, or `undefined` for a day or something that isn't a time. */
function instantOfTime(value: CalendarTime, clock: ZoneClock): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined
  if (typeof value !== "string") {
    const time = value.getTime()
    return Number.isNaN(time) ? undefined : time
  }
  const wall = floatingTime.exec(value)
  if (wall) return clock.instantAt(dayNumber(wall[1]!), Number(wall[2]) * 60 + Number(wall[3]))
  if (isPlainDay(value)) return undefined
  const time = Date.parse(value)
  return Number.isNaN(time) ? undefined : time
}

function indexEvent(event: CalendarEvent, clock: ZoneClock): IndexedEvent | undefined {
  const { start, end } = event
  if (isPlainDay(start)) {
    const first = dayNumber(start)
    const last = isPlainDay(end) ? dayNumber(end) : first
    return { event, allDay: true, start: first, end: Math.max(first, last) }
  }
  const own = event.timeZone === undefined ? clock : clockOf(event.timeZone)
  const from = instantOfTime(start, own)
  if (from === undefined) return undefined
  return { event, allDay: false, start: from, end: Math.max(from, instantOfTime(end, own) ?? from) }
}

const byStart = (a: IndexedEvent, b: IndexedEvent) => a.start - b.start || b.end - a.end

const windowsKept = 4

/**
 * Reads events into numbers, each once: an event that stays the same object keeps its reading, so a change reads one.
 * An event whose start isn't a time is left out. A series is read once too, and each of its dates keeps its object
 * while the series does.
 */
function createEventIndexer() {
  let zone: string | undefined
  let read = new WeakMap<CalendarEvent, IndexedEvent>()
  let seriesRead = new WeakMap<CalendarEvent, CalendarSeries<CalendarEvent> | null>()
  let dates = new WeakMap<CalendarEvent, Map<number, IndexedEvent>>()

  const dateOf = (series: CalendarSeries<CalendarEvent>, wall: number): IndexedEvent => {
    let known = dates.get(series.event)
    if (!known) {
      known = new Map()
      dates.set(series.event, known)
    }
    let entry = known.get(wall)
    if (!entry) {
      const id = occurrenceId(series, wall)
      const times = timesOfOccurrence(series, wall)
      const { recurrence: _rule, ...master } = series.event
      const shown = timesAsEvent(series, times)
      const event: CalendarEvent = {
        ...master,
        id,
        ...shown,
        repeats: true,
        seriesId: master.id,
        originalStart: shown.start,
      }
      entry = { event, allDay: series.allDay, ...times, occurrence: { series, wall } }
      known.set(wall, entry)
    }
    return entry
  }

  return (events: readonly CalendarEvent[], clock: ZoneClock): EventIndex => {
    if (clock.timeZone !== zone) {
      zone = clock.timeZone
      read = new WeakMap()
      seriesRead = new WeakMap()
      dates = new WeakMap()
    }
    const timed: IndexedEvent[] = []
    const allDay: IndexedEvent[] = []
    const byId = new Map<string, IndexedEvent>()
    const series: CalendarSeries<CalendarEvent>[] = []
    const seriesById = new Map<string, CalendarSeries<CalendarEvent>>()
    const overrides: CalendarEvent[] = []
    let longest = 0
    for (const event of events) {
      let entry = read.get(event)
      if (!entry) {
        entry = indexEvent(event, clock)
        if (!entry) continue
        read.set(event, entry)
      }
      byId.set(event.id, entry)
      let repeating = seriesRead.get(event)
      if (repeating === undefined) {
        repeating = event.recurrence
          ? (readSeries(event, entry, entry.allDay ? clock : clockOf(event.timeZone ?? clock.timeZone)) ?? null)
          : null
        seriesRead.set(event, repeating)
      }
      if (repeating) {
        series.push(repeating)
        seriesById.set(event.id, repeating)
        continue
      }
      if (event.seriesId !== undefined && event.originalStart !== undefined) overrides.push(event)
      if (entry.allDay) allDay.push(entry)
      else {
        timed.push(entry)
        longest = Math.max(longest, entry.end - entry.start)
      }
    }
    timed.sort(byStart)
    allDay.sort(byStart)
    const changed = changedDates(overrides, seriesById)
    const shows = (one: CalendarSeries<CalendarEvent>, wall: number) => changed.get(one.event)?.has(wall) !== true

    const find = (id: string): IndexedEvent | undefined => {
      const known = byId.get(id)
      if (known && !seriesById.has(id)) return known
      const named = parseOccurrenceId(id)
      const owner = named ? seriesById.get(named.seriesId) : undefined
      if (named && owner && shows(owner, named.wall) && isOccurrence(owner, named.wall))
        return dateOf(owner, named.wall)
      const own = seriesById.get(id)
      return own && shows(own, own.start) && isOccurrence(own, own.start) ? dateOf(own, own.start) : undefined
    }

    const windows = new Map<string, EventIndex>()
    const changedOf = (seriesId: string) => overrides.filter((event) => event.seriesId === seriesId)
    const base: EventIndex = { timed, allDay, longest, find, series, changedOf, within: () => base }
    if (series.length === 0) return base
    base.within = (days) => {
      const key = `${String(days[0]?.day)}/${String(days.length)}`
      const kept = windows.get(key)
      if (kept) return kept
      const [moreTimed, moreAllDay] = [[...timed], [...allDay]]
      let reach = longest
      for (const each of series) {
        for (const wall of wallsWithin(each, days)) {
          if (!shows(each, wall)) continue
          const entry = dateOf(each, wall)
          if (entry.allDay) moreAllDay.push(entry)
          else {
            moreTimed.push(entry)
            reach = Math.max(reach, entry.end - entry.start)
          }
        }
      }
      const index: EventIndex = {
        ...base,
        timed: moreTimed.toSorted(byStart),
        allDay: moreAllDay.toSorted(byStart),
        longest: reach,
      }
      if (windows.size >= windowsKept) windows.delete(windows.keys().next().value!)
      windows.set(key, index)
      return index
    }
    return base
  }
}

function changedDates(
  overrides: readonly CalendarEvent[],
  seriesById: ReadonlyMap<string, CalendarSeries<CalendarEvent>>,
) {
  const changed = new Map<CalendarEvent, Set<number>>()
  for (const override of overrides) {
    const series = seriesById.get(override.seriesId ?? "")
    const wall = series && originalWall(override.originalStart, series)
    if (!series || wall === undefined) continue
    const walls = changed.get(series.event) ?? new Set<number>()
    walls.add(wall)
    changed.set(series.event, walls)
  }
  return changed
}

function timesAsEvent(series: CalendarSeries<CalendarEvent>, { start, end }: { start: number; end: number }) {
  if (series.allDay) return { start: plainOf(start), end: plainOf(end) }
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() }
}

const plainOf = (day: number) => new Date(day * dayMs).toISOString().slice(0, 10)

function firstFrom(entries: readonly IndexedEvent[], start: number) {
  let [low, high] = [0, entries.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (entries[middle]!.start < start) low = middle + 1
    else high = middle
  }
  return low
}

/** The timed events that touch `[from, to)`, in time order. */
function timedWithin({ timed, longest }: EventIndex, from: number, to: number): IndexedEvent[] {
  const found: IndexedEvent[] = []
  for (let at = firstFrom(timed, from - longest); at < timed.length; at += 1) {
    const entry = timed[at]!
    if (entry.start >= to) break
    if (entry.end > from || entry.start >= from) found.push(entry)
  }
  return found
}

/** Whether an event draws as a bar over its days rather than at its hours: it lasts all day, or a day or more. */
const spansDays = ({ allDay, start, end }: IndexedEvent) => allDay || end - start >= dayMs

export { createEventIndexer, indexEvent, instantOfTime, spansDays, timedWithin }
export type { CalendarEvent, CalendarTime, EventIndex, IndexedEvent }
