import type { ChangeDetails, PrimitiveContext } from "@ui-sdk/core"

import type { PlainDay } from "@/components/ui/day-schedule-time"
import type { CalendarDraft, CalendarEventChange, CalendarPermission } from "@/components/ui/event-calendar-changes"
import type { ZoneClock } from "@/components/ui/event-calendar-clock"
import type { CalendarEvent, EventIndex } from "@/components/ui/event-calendar-index"
import type { CalendarView } from "@/components/ui/event-calendar-period"
import type { CalendarSeriesChange } from "@/components/ui/event-calendar-series"
import type { CalendarText, EventSpan } from "@/components/ui/event-calendar-text"

/**
 * Why the calendar changed: a drag ended, a key moved an event or the focus, a press, an undo, or a call. "drag-end",
 * "move-key" and "undo" aren't in UI SDK's shared vocabulary.
 */
const CalendarReason = {
  drag: "drag-end",
  key: "move-key",
  press: "item-press",
  undo: "undo",
  imperative: "imperative",
} as const
type CalendarReason = (typeof CalendarReason)[keyof typeof CalendarReason]

type CalendarChangeDetails = ChangeDetails<CalendarReason>

/** What the calendar worked out from its props: its events by time, its clock and how it writes. */
type CalendarModel = {
  index: EventIndex
  clock: ZoneClock
  text: CalendarText
  /** The day weeks start on: 0 Sunday to 6 Saturday. */
  weekStart: number
  /** Where a day of hours opens, in minutes past midnight. */
  startMinutes: number
  slotMinutes: number
  views: readonly CalendarView[]
  /** The first render's day when neither `date` nor `defaultDate` is given. */
  today: PlainDay
}

type EventCalendarOptions = {
  model: CalendarModel
  date?: PlainDay
  defaultDate?: PlainDay
  onDateChange?: (date: PlainDay, details: CalendarChangeDetails) => void
  view?: CalendarView
  defaultView?: CalendarView
  onViewChange?: (view: CalendarView, details: CalendarChangeDetails) => void
  allow?: CalendarPermission
  onEventChange?: (change: CalendarEventChange, details: CalendarChangeDetails) => unknown
  onCreate?: (draft: CalendarDraft, details: CalendarChangeDetails) => unknown
  onCompose?: (draft: CalendarDraft, details: { event?: Event | undefined }) => void
  onRemove?: (event: CalendarEvent, details: CalendarChangeDetails) => unknown
  onRestore?: (event: CalendarEvent, details: CalendarChangeDetails) => unknown
  /**
   * A move, a change of length or a removal of a date of a series, once the person said which dates it reaches (an
   * agent passes `scope`). `applySeriesChange(events, change)` saves it to a list; undo sends the change back.
   */
  onSeriesChange?: (change: CalendarSeriesChange, details: CalendarChangeDetails) => unknown
  onOpen?: (event: CalendarEvent, details: { event?: Event | undefined }) => void
  /** The events to show differently while the app saves. */
  onPendingChange?: (pending: PendingEvents) => void
}

const CalendarPopup = { event: "event", more: "more", draft: "draft" } as const

type CalendarPopupState =
  | { kind: typeof CalendarPopup.event; key: string; id: string }
  | { kind: typeof CalendarPopup.more; key: string; day: number; ids: readonly string[] | null }
  | { kind: typeof CalendarPopup.draft; span: EventSpan }

/** What a person does to a date of a series, while the calendar asks which dates it reaches. */
const SeriesAction = { move: "move", resize: "resize", remove: "remove" } as const
type SeriesAction = (typeof SeriesAction)[keyof typeof SeriesAction]

/** The question the scope dialog asks: the act, the date (its id, title and times), and where it goes (`null` to go). */
type ScopeQuestion = { action: SeriesAction; id: string; title: string; from: EventSpan; span: EventSpan | null }

/** What just happened, said on the calendar until something else does, with a way back. */
type CalendarNotice = { text: string; undo: boolean }

/** Events shown as a person left them while the app saves: at their new times, new, or gone. */
type PendingEvents = ReadonlyMap<string, CalendarEvent | null>

type EventCalendarState = {
  view: CalendarView
  date: PlainDay
  /** The day and slot with the tab stop. */
  day: PlainDay
  minutes: number
  /** The event with the tab stop among its day's, or `null` for the day's first. */
  stop: string | null
  selected: string | null
  popup: CalendarPopupState | null
  notice: CalendarNotice | null
  scope: ScopeQuestion | null
}

export const CalendarSlot = {
  root: "root",
  grid: "grid",
  instructions: "instructions",
  day: "day",
  slot: "slot",
  event: "event",
  listed: "listed",
  more: "more",
} as const
export type CalendarSlot = (typeof CalendarSlot)[keyof typeof CalendarSlot]
type CalendarContext = PrimitiveContext<EventCalendarOptions, EventCalendarState, CalendarSlot>

/** An event's part: the same event has one on each day or week it's drawn on. */
const eventKey = (day: number, id: string) => `${String(day)}/${id}`
const eventOfKey = (key: string) => key.slice(key.indexOf("/") + 1)
const dayOfKey = (key: string) => Number(key.slice(0, key.indexOf("/")))

export { CalendarPopup, CalendarReason, dayOfKey, eventKey, eventOfKey, SeriesAction }
export type {
  CalendarChangeDetails,
  CalendarContext,
  CalendarModel,
  CalendarNotice,
  CalendarPopupState,
  EventCalendarOptions,
  EventCalendarState,
  PendingEvents,
  ScopeQuestion,
}
