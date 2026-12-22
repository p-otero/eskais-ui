import { isPlainDay } from "@/components/ui/day-schedule-time"
import { dayNumber, minuteMs, plainDay, type ZoneClock } from "@/components/ui/event-calendar-clock"
import {
  instantOfTime,
  type CalendarEvent,
  type CalendarTime,
  type IndexedEvent,
} from "@/components/ui/event-calendar-index"
import type { EventSpan } from "@/components/ui/event-calendar-text"

/** A start and an end as an app stores them: days for something that lasts all day, else ISO instants. */
type CalendarTimes = { start: string; end: string }

/** Where an event goes: the same event with a new start and end. */
type CalendarEventChange = CalendarTimes & { event: CalendarEvent }

/** A new event, before the app gives it an id. */
type CalendarDraft = CalendarTimes & { title: string }

/**
 * Whether an event can be where someone puts it, asked while they drag: `false`, or a sentence saying why, refuses.
 * `event` is `null` for a new one.
 */
type CalendarPermission = (change: CalendarTimes & { event: CalendarEvent | null }) => boolean | string

const timesOf = ({ allDay, start, end }: EventSpan): CalendarTimes =>
  allDay
    ? { start: plainDay(start), end: plainDay(end) }
    : { start: new Date(start).toISOString(), end: new Date(end).toISOString() }

const sameSpan = (a: EventSpan, b: EventSpan) => a.allDay === b.allDay && a.start === b.start && a.end === b.end

/** Minutes past midnight on the calendar's clock. */
const wallOf = (instant: number, clock: ZoneClock) =>
  Math.round(instant / minuteMs + clock.offsetAt(instant)) - clock.dayOf(instant) * 1440

/** An event `days` later, or earlier: a timed one keeps its wall time and its length. */
function shiftedByDays({ allDay, start, end }: EventSpan, days: number, clock: ZoneClock): EventSpan {
  if (allDay) return { allDay, start: start + days, end: end + days }
  return startingAt({ allDay, start, end }, clock.dayOf(start) + days, wallOf(start, clock), clock)
}

/** A timed event that starts at `minutes` past midnight of `day` and lasts as long as it did. */
function startingAt({ start, end }: EventSpan, day: number, minutes: number, clock: ZoneClock): EventSpan {
  const at = clock.instantAt(day, minutes)
  return { allDay: false, start: at, end: at + (end - start) }
}

const shiftedByMinutes = (span: EventSpan, minutes: number, clock: ZoneClock) =>
  startingAt(span, clock.dayOf(span.start), wallOf(span.start, clock) + minutes, clock)

/** A span read from what an app or an agent wrote: two days, or two times. `undefined` when it isn't either. */
function spanFrom(start: CalendarTime, end: CalendarTime, clock: ZoneClock): EventSpan | undefined {
  if (isPlainDay(start)) {
    return isPlainDay(end) ? { allDay: true, start: dayNumber(start), end: dayNumber(end) } : undefined
  }
  const [from, to] = [instantOfTime(start, clock), instantOfTime(end, clock)]
  return from === undefined || to === undefined ? undefined : { allDay: false, start: from, end: to }
}

/** The same event at other times. */
const eventAt = (event: CalendarEvent, span: EventSpan): CalendarEvent => {
  const times = timesOf(span)
  return { ...event, start: times.start, end: times.end }
}

const spanOf = ({ allDay, start, end }: IndexedEvent): EventSpan => ({ allDay, start, end })

export { eventAt, sameSpan, shiftedByDays, shiftedByMinutes, spanFrom, spanOf, startingAt, timesOf, wallOf }
export type { CalendarDraft, CalendarEventChange, CalendarPermission, CalendarTimes }
