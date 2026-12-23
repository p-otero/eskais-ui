import { minutesPerDay } from "@/components/ui/event-calendar-clock"
import type { CalendarEvent, CalendarTime, IndexedEvent } from "@/components/ui/event-calendar-index"
import {
  occurrenceId,
  originalStartOf,
  originalWall,
  type CalendarSeries,
} from "@/components/ui/event-calendar-occurrences"
import type { EventSpan } from "@/components/ui/event-calendar-text"
import { isoDay } from "@/lib/recurrence-days"
import { formatRecurrence, type RecurrenceSet } from "@/lib/recurrence-rule"
import { SeriesScope, shiftSeries, skipOccurrence, splitSeries } from "@/lib/recurrence-series"

/**
 * A change to a date of a series, as the app saves it: put `next` where `series` is (add it back when it's gone, take
 * `series` away when `next` is `null`), add `added` and take away `removed`. `applySeriesChange` does that to a list.
 */
type CalendarSeriesChange = {
  scope: SeriesScope
  /** The date acted on, as it was. */
  occurrence: CalendarEvent
  /** Its times after: `null` when it's removed. */
  to: { start: CalendarTime; end: CalendarTime } | null
  /** The series as it was. */
  series: CalendarEvent
  /** The series after: a skipped date, an earlier end or new times; `null` when none of it is left. */
  next: CalendarEvent | null
  /** The date on its own (`single`), or the series from that date on (`following`), with ids the calendar proposes. */
  added: readonly CalendarEvent[]
  /** Dates changed on their own before that the change takes with it. */
  removed: readonly CalendarEvent[]
}

type Series = CalendarSeries<CalendarEvent>

const withSet = (event: CalendarEvent, set: RecurrenceSet): CalendarEvent => ({
  ...event,
  recurrence: formatRecurrence(set),
})

function timesAt(series: Series, wall: number, length: number) {
  if (series.allDay) {
    const day = Math.floor(wall / minutesPerDay)
    return { start: isoDay(day), end: isoDay(day + length) }
  }
  const start = series.zone.instantOf(wall)
  return { start: new Date(start).toISOString(), end: new Date(series.zone.instantOf(wall + length)).toISOString() }
}

function placeOf(series: Series, span: EventSpan) {
  if (series.allDay) return { wall: span.start * minutesPerDay, length: span.end - span.start }
  const wall = series.zone.wallOf(span.start)
  return { wall, length: Math.max(0, series.zone.wallOf(span.end) - wall) }
}

function moveOf(from: number, to: number) {
  const days = Math.floor(to / minutesPerDay) - Math.floor(from / minutesPerDay)
  return { days, minutes: to - days * minutesPerDay - from }
}

const changedFrom = (changed: readonly CalendarEvent[], series: Series, at: number) =>
  changed.filter((event) => (originalWall(event.originalStart, series) ?? at) >= at)

/**
 * What a move, a change of length (`to`) or a removal (`to` is `null`) of a date does to its series in a scope.
 * `single` skips the date with an `EXDATE` and adds it on its own; `following` ends the series before it with `UNTIL`
 * (or what is left of its `COUNT`) and starts a new one there; `all` changes the series itself. `following` on the
 * first date is `all`. `changed` are the series' dates changed on their own.
 */
function seriesChangeOf(
  entry: IndexedEvent,
  to: EventSpan | null,
  scope: SeriesScope,
  changed: readonly CalendarEvent[],
): CalendarSeriesChange {
  if (!entry.occurrence) throw new RangeError(`"${entry.event.title}" isn't a date of a series.`)
  const { series, wall } = entry.occurrence
  const master = series.event
  const place = { zone: series.zone, allDay: series.allDay }
  const target = to && placeOf(series, to)
  const base = {
    scope,
    occurrence: entry.event,
    series: master,
    to: target && timesAt(series, target.wall, target.length),
  }
  const reach = scope === SeriesScope.following && wall <= series.start ? SeriesScope.all : scope
  if (reach === SeriesScope.single) {
    const next = withSet(master, skipOccurrence(series.set, wall, place))
    if (!target) return { ...base, next, added: [], removed: [] }
    const { recurrence: _rule, ...date } = entry.event
    const own: CalendarEvent = {
      ...date,
      ...timesAt(series, target.wall, target.length),
      seriesId: master.id,
      originalStart: originalStartOf(series, wall),
    }
    return { ...base, next, added: [own], removed: [] }
  }
  if (reach === SeriesScope.following) {
    const { before, after } = splitSeries(series.set, series.start, wall, place)
    const next = before && withSet(master, before)
    const removed = changedFrom(changed, series, wall)
    if (!target) return { ...base, next, added: [], removed }
    const moved = moveOf(wall, target.wall)
    const rest: CalendarEvent = {
      ...withSet(master, shiftSeries(after, moved.days, moved.minutes)),
      id: occurrenceId(series, wall),
      ...timesAt(series, target.wall, target.length),
    }
    return { ...base, next, added: [rest], removed }
  }
  if (!target) return { ...base, next: null, added: [], removed: [...changed] }
  const moved = moveOf(wall, target.wall)
  const next: CalendarEvent = {
    ...withSet(master, shiftSeries(series.set, moved.days, moved.minutes)),
    ...timesAt(series, series.start + moved.days * minutesPerDay + moved.minutes, target.length),
  }
  return { ...base, next, added: [], removed: [] }
}

/** The change that takes a series change back. */
function reverseSeriesChange(change: CalendarSeriesChange): CalendarSeriesChange {
  return {
    ...change,
    series: change.next ?? change.series,
    next: change.series,
    to: { start: change.occurrence.start, end: change.occurrence.end },
    added: change.removed,
    removed: change.added,
  }
}

/** A list of events with a series change saved: the series replaced, added back or taken away, dates added and taken away. */
function applySeriesChange(events: readonly CalendarEvent[], change: CalendarSeriesChange): CalendarEvent[] {
  const gone = new Set([change.series.id, ...change.removed.map(({ id }) => id), ...change.added.map(({ id }) => id)])
  const kept = events.filter(({ id }) => !gone.has(id))
  return [...kept, ...(change.next ? [change.next] : []), ...change.added]
}

export { applySeriesChange, reverseSeriesChange, seriesChangeOf }
export type { CalendarSeriesChange }
