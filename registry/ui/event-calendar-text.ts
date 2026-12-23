import { formatDateRange, type PlainDay } from "@/components/ui/day-schedule-time"
import { clockOf, dayMs, dayNumber, minuteMs, plainDay, type ZoneClock } from "@/components/ui/event-calendar-clock"
import type { IndexedEvent } from "@/components/ui/event-calendar-index"
import { CalendarView, type CalendarPeriod } from "@/components/ui/event-calendar-period"
import type { SeriesScope } from "@/lib/recurrence-series"

/** Every text the calendar writes itself, in English by default. Days, months and times come from the locale. */
type EventCalendarLabels = {
  view: string
  views: Record<CalendarView, string>
  previous: Record<CalendarView, string>
  next: Record<CalendarView, string>
  today: string
  now: string
  goToDate: string
  newEvent: string
  allDay: string
  /** A row or a busy time's button: how many more events there are. */
  more: (count: number) => string
  eventCount: (count: number) => string
  /** A stretch of time in words: `10:00 to 11:30`. */
  range: (start: string, end: string) => string
  noEvents: string
  title: string
  untitled: string
  save: string
  moreOptions: string
  remove: string
  removing: string
  close: string
  undo: string
  locked: string
  repeats: string
  /** Read after an event's name, for the keys that move it. */
  eventHint: string
  moved: (title: string, when: string) => string
  removed: (title: string) => string
  created: (title: string, when: string) => string
  /** A move, a change of length or a removal that didn't happen, with the app's reason if it gave one. */
  refused: (title: string, reason: string | undefined) => string
  /** The question asked when a date of a series changes or goes, and its answers. */
  changeSeries: string
  removeSeries: string
  seriesScopes: Record<SeriesScope, string>
  /** Saves a change of a date of a series. */
  confirm: string
  cancel: string
}

const english: EventCalendarLabels = {
  view: "View",
  views: { month: "Month", week: "Week", day: "Day", list: "List" },
  previous: { month: "Previous month", week: "Previous week", day: "Previous day", list: "Previous month" },
  next: { month: "Next month", week: "Next week", day: "Next day", list: "Next month" },
  today: "Today",
  now: "Now",
  goToDate: "Go to a date",
  newEvent: "New event",
  allDay: "All day",
  more: (count) => `${String(count)} more`,
  eventCount: (count) => (count === 0 ? "no events" : count === 1 ? "1 event" : `${String(count)} events`),
  range: (start, end) => `${start} to ${end}`,
  noEvents: "Nothing here",
  title: "Title",
  untitled: "(No title)",
  save: "Save",
  moreOptions: "More options",
  remove: "Delete",
  removing: "Delete event",
  close: "Close",
  undo: "Undo",
  locked: "Locked",
  repeats: "Repeats",
  eventHint: "Alt with the arrows moves it. Alt and Shift with the arrows change its length.",
  moved: (title, when) => `${title}: ${when}`,
  removed: (title) => `${title} deleted`,
  created: (title, when) => `${title} added: ${when}`,
  refused: (title, reason) => (reason ? `${title} stays as it was: ${reason}` : `${title} stays as it was`),
  changeSeries: "Change recurring event",
  removeSeries: "Delete recurring event",
  seriesScopes: { single: "This event", following: "This and following events", all: "All events" },
  confirm: "OK",
  cancel: "Cancel",
}

/** When something happens, as numbers: instants in ms, or days when it takes whole days. */
type EventSpan = Pick<IndexedEvent, "allDay" | "start" | "end">

type CalendarText = {
  labels: EventCalendarLabels
  /** A wall time: `9:30 AM`, `09:30`. */
  time: (minutes: number) => string
  /** The same without `:00` where the locale says AM or PM: `9 AM`. */
  shortTime: (minutes: number) => string
  /** An instant's wall time on the calendar's clock. */
  timeAt: (instant: number) => string
  shortTimeAt: (instant: number) => string
  dayLong: (day: number) => string
  dayShort: (day: number) => string
  dayOfMonth: (day: number) => string
  weekday: (day: number, width: "short" | "long" | "narrow") => string
  title: (period: CalendarPeriod, date: PlainDay) => string
  /** `10:00 to 11:30`, or all day; with its days when it has more than one. */
  times: (span: EventSpan) => string
  /** The day, then its times. */
  when: (span: EventSpan) => string
  /**
   * An event's whole name, as screen readers and agents read it: its title, times and day. `short` writes the times as
   * a line of a month does.
   */
  eventName: (entry: IndexedEvent, short?: boolean) => string
  /** The name of a list's line, which opens with what the line shows. */
  lineName: (entry: IndexedEvent, shown: { time: string; detail: string | undefined }) => string
}

type DateFormat = (value: number) => string

// Perf: an `Intl.DateTimeFormat` takes about a millisecond to make, so each one waits until a view writes with it.
function onceNeeded<Value>(make: () => Value) {
  let made: { value: Value } | undefined
  return () => (made ??= { value: make() }).value
}

function cachedFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions, unit: number): DateFormat {
  const format = onceNeeded(() => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }))
  const texts = new Map<number, string>()
  return (value) => {
    let text = texts.get(value)
    if (text === undefined) {
      text = format().format(value * unit)
      texts.set(value, text)
    }
    return text
  }
}

function localeFormats(locale: string | undefined) {
  const time = cachedFormat(locale, { hour: "numeric", minute: "2-digit" }, minuteMs)
  const hour = cachedFormat(locale, { hour: "numeric" }, minuteMs)
  const day = (options: Intl.DateTimeFormatOptions) => cachedFormat(locale, options, dayMs)
  const twelveHours = onceNeeded(
    () => new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: "UTC" }).resolvedOptions().hour12 === true,
  )
  return {
    time,
    shortTime: (minutes: number) => (minutes % 60 === 0 && twelveHours() ? hour(minutes) : time(minutes)),
    dayLong: day({ weekday: "long", day: "numeric", month: "long" }),
    dayFull: day({ weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    dayShort: day({ weekday: "short", day: "numeric", month: "short" }),
    dayOfMonth: day({ day: "numeric" }),
    month: day({ month: "long", year: "numeric" }),
    week: onceNeeded(
      () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }),
    ),
    weekdays: {
      short: day({ weekday: "short" }),
      long: day({ weekday: "long" }),
      narrow: day({ weekday: "narrow" }),
    },
  }
}

const formatsByLocale = new Map<string, ReturnType<typeof localeFormats>>()

// Perf: a locale's formats and the texts they wrote are kept for the page: an event's time is one of 1,440.
function formatsOf(locale: string | undefined) {
  const key = locale ?? ""
  let formats = formatsByLocale.get(key)
  if (!formats) {
    formats = localeFormats(locale)
    formatsByLocale.set(key, formats)
  }
  return formats
}

const joined = (parts: readonly (string | false | undefined)[]) => parts.filter(Boolean).join(", ")

const monthDay = (day: PlainDay) => dayNumber(`${day.slice(0, 7)}-15`)

/** Writes days, times and events in a locale, on the calendar's clock. */
function calendarText(locale: string | undefined, clock: ZoneClock, labels: EventCalendarLabels): CalendarText {
  const formats = formatsOf(locale)
  const wallOf = (instant: number) => {
    const shown = instant / minuteMs + clock.offsetAt(instant)
    return ((Math.round(shown) % 1440) + 1440) % 1440
  }
  const timeAt = (instant: number) => formats.time(wallOf(instant))
  const shortTimeAt = (instant: number) => formats.shortTime(wallOf(instant))
  const marks = ({ event }: IndexedEvent) => [event.repeats && labels.repeats, event.locked && labels.locked]

  const timesWith = (write: (instant: number) => string, { allDay, start, end }: EventSpan) => {
    if (allDay) {
      if (start === end) return labels.allDay
      return labels.range(formats.dayShort(start), formats.dayShort(end))
    }
    if (end === start) return write(start)
    const [first, last] = [clock.dayOf(start), clock.dayOf(end - 1)]
    if (first === last) return labels.range(write(start), write(end))
    return labels.range(`${formats.dayShort(first)} ${write(start)}`, `${formats.dayShort(last)} ${write(end)}`)
  }

  const times = (span: EventSpan) => timesWith(timeAt, span)

  const onlyDay = (span: EventSpan) => {
    const first = span.allDay ? span.start : clock.dayOf(span.start)
    const last = span.allDay ? span.end : clock.dayOf(Math.max(span.start, span.end - 1))
    return first === last ? formats.dayLong(first) : undefined
  }

  const when = (span: EventSpan) => joined([onlyDay(span), times(span)])

  // Spec: WCAG 2.5.3 asks for the shown words together in the name, so the times follow the title and the day comes last.
  const eventName: CalendarText["eventName"] = (entry, short = false) =>
    joined([
      entry.event.title || labels.untitled,
      timesWith(short ? shortTimeAt : timeAt, entry),
      onlyDay(entry),
      ...marks(entry),
    ])

  const lineName: CalendarText["lineName"] = (entry, { time, detail }) => {
    const whole = times(entry)
    return joined([
      time,
      entry.event.title || labels.untitled,
      detail,
      time === whole || detail === whole ? undefined : whole,
      onlyDay(entry),
      ...marks(entry),
    ])
  }

  return {
    labels,
    time: formats.time,
    shortTime: formats.shortTime,
    timeAt,
    shortTimeAt,
    dayLong: formats.dayLong,
    dayShort: formats.dayShort,
    dayOfMonth: formats.dayOfMonth,
    weekday: (day, width) => formats.weekdays[width](day),
    title: ({ view, from, to }, date) => {
      if (view === CalendarView.day) return formats.dayFull(from)
      if (view === CalendarView.week) return formatDateRange(formats.week(), from * dayMs, to * dayMs)
      return formats.month(monthDay(date))
    },
    times,
    when,
    eventName,
    lineName,
  }
}

/** The time an event has where it was planned, when the calendar is on another clock: `4:00 AM to 5:00 AM`. */
function timesThere(text: CalendarText, locale: string | undefined, entry: IndexedEvent, clock: ZoneClock) {
  const { timeZone } = entry.event
  if (entry.allDay || timeZone === undefined || timeZone === clock.timeZone) return undefined
  const there = clockOf(timeZone)
  if (there.offsetAt(entry.start) === clock.offsetAt(entry.start)) return undefined
  return calendarText(locale, there, text.labels).times(entry)
}

const isToday = (day: number, today: PlainDay) => plainDay(day) === today

export { calendarText, english, isToday, timesThere }
export type { CalendarText, EventCalendarLabels, EventSpan }
