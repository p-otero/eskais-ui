"use client"

import { firstDayOfWeek } from "@ui-sdk/core/date"
import { createParts, usePart, usePrimitive, type PartProps } from "@ui-sdk/react/primitive"
import { lazy, Suspense, useMemo, useState, type ReactNode } from "react"

import { isPlainDay, parseTime } from "@/components/ui/day-schedule-time"
import type {
  CalendarDraft,
  CalendarEventChange,
  CalendarPermission,
  CalendarTimes,
} from "@/components/ui/event-calendar-changes"
import { clockOf, dayNumber, plainDay } from "@/components/ui/event-calendar-clock"
import { EventHint } from "@/components/ui/event-calendar-event"
import { CalendarHeader } from "@/components/ui/event-calendar-header"
import { CalendarHours } from "@/components/ui/event-calendar-hours"
import { createEventIndexer, type CalendarEvent, type CalendarTime } from "@/components/ui/event-calendar-index"
import { CalendarDayList, CalendarList } from "@/components/ui/event-calendar-list"
import { CalendarAllDay, CalendarMonth } from "@/components/ui/event-calendar-month"
import { CalendarNotice } from "@/components/ui/event-calendar-notice"
import { CalendarView, calendarViews, periodOf } from "@/components/ui/event-calendar-period"
import { CalendarPopups } from "@/components/ui/event-calendar-popups"
import { applySeriesChange, type CalendarSeriesChange } from "@/components/ui/event-calendar-series"
import { eventCalendar } from "@/components/ui/event-calendar-primitive"
import { eventCalendarRemoval } from "@/components/ui/event-calendar-removal-primitive"
import {
  CalendarReason,
  type CalendarChangeDetails,
  type CalendarModel,
  type EventCalendarOptions,
  type EventCalendarState,
  type PendingEvents,
} from "@/components/ui/event-calendar-state"
import { CalendarDayNames, CalendarDayStrip } from "@/components/ui/event-calendar-strip"
import { calendarText, english, type EventCalendarLabels } from "@/components/ui/event-calendar-text"
import { useCalendarNow } from "@/components/ui/use-event-calendar-now"
import { useNarrowCalendar } from "@/components/ui/use-event-calendar-size"
import { useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"
import { useLocale, useTimeZone } from "@/lib/locale"
import { cn } from "@/lib/utils"

// Perf: only a calendar with series asks which dates a change reaches, so the dialog loads apart from the calendar.
const CalendarScopeDialog = lazy(() =>
  import("@/components/ui/event-calendar-scope").then((module) => ({ default: module.CalendarScopeDialog })),
)

type EventCalendarProps = Omit<PartProps<"div">, "children" | "onChange"> &
  Omit<EventCalendarOptions, "model" | "onPendingChange"> & {
    /** Names the calendar, like "Bookings". */
    label: string
    events: readonly CalendarEvent[]
    /** The views it offers, in order. @defaultValue ["month", "week", "day", "list"] */
    views?: readonly CalendarView[]
    /** The zone whose days and hours it shows, like `Europe/Madrid`; the reader's own by default. */
    timeZone?: string
    /** For the names of days, the times and the day a week starts on; the page's language by default. */
    locale?: string
    /** The day weeks start on, 0 Sunday to 6 Saturday; the locale's by default. */
    weekStart?: number
    /** The time a day opens at, scrolled to the top: every hour is there. @defaultValue "08:00" */
    startTime?: string
    /** How far apart the times are that a drag, an arrow or a press can reach, in minutes. @defaultValue 15 */
    slotMinutes?: number
    /**
     * The most events side by side; more lie over one another or become a list of names. By default, as many as can be
     * read at the column's width. `Infinity` puts them all side by side.
     */
    maxLanes?: number
    /** The current time, for a page whose "now" is fixed; the clock by default. */
    now?: CalendarTime
    /** More about an event in its details, under its time, like a link to edit it. */
    renderDetails?: (event: CalendarEvent) => ReactNode
    /** More controls beside the views. */
    toolbar?: ReactNode
    /** `false` leaves out the title, the arrows and the views, for a page that has its own. @defaultValue true */
    header?: boolean
    labels?: Partial<EventCalendarLabels>
  }

const { Root: RemovalRoot } = /* @__PURE__ */ createParts(eventCalendarRemoval, { root: "div" })

const noPending: PendingEvents = new Map()
const viewOf = ({ view }: EventCalendarState) => view
const dateOf = ({ date }: EventCalendarState) => date
const dayOf = ({ day }: EventCalendarState) => day

const sizes =
  // oxlint-disable-next-line shadcn/no-arbitrary-values -- the calendar's own measures, in rem so they follow the text: an hour, a line of events, the hours' gutter and the corners of what it draws
  "[--calendar-hour:3.5rem] [--calendar-row:1.25rem] [--calendar-line:1rem] [--calendar-number:1.75rem] [--calendar-dot-cell:2.75rem] [--calendar-gutter:3.5rem] [--calendar-list-time:7rem] [--calendar-block-inset:0.4375rem] [--calendar-block-pad:0.125rem] [--calendar-block-radius:min(var(--control-radius),0.5rem)] [--calendar-row-radius:min(var(--control-radius),0.3125rem)] data-narrow:[--calendar-list-time:6.5rem] in-data-[density=compact]:[--calendar-hour:3rem] in-data-[density=compact]:[--calendar-number:1.5rem] pointer-coarse:[--calendar-hour:4.5rem]"

const rootClassName = `relative flex h-176 min-h-0 min-w-0 flex-col gap-group ${sizes}`

function withPending(events: readonly CalendarEvent[], pending: PendingEvents): readonly CalendarEvent[] {
  if (pending.size === 0) return events
  const known = new Set(events.map(({ id }) => id))
  const kept = events.flatMap((event) => {
    const left = pending.get(event.id)
    return left === undefined ? [event] : (left ?? [])
  })
  return [...kept, ...[...pending].flatMap(([id, event]) => (event && !known.has(id) ? [event] : []))]
}

type ModelProps = Pick<
  EventCalendarProps,
  "events" | "views" | "timeZone" | "locale" | "weekStart" | "startTime" | "slotMinutes" | "labels"
>

const defaultSlotMinutes = 15

function useCalendarModel(props: ModelProps, pending: PendingEvents) {
  const { events, views = calendarViews, weekStart, startTime = "08:00", slotMinutes = defaultSlotMinutes } = props
  const locale = useLocale(props.locale)
  const timeZone = useTimeZone(props.timeZone)
  const clock = clockOf(timeZone)
  const [today] = useState(() => plainDay(clock.dayOf(Date.now())))
  const [indexer] = useState(createEventIndexer)
  const labels = useMemo(() => ({ ...english, ...props.labels }), [props.labels])
  const text = useMemo(() => calendarText(locale, clock, labels), [locale, clock, labels])
  const index = useMemo(() => indexer(withPending(events, pending), clock), [indexer, events, pending, clock])
  const model = useMemo<CalendarModel>(
    () => ({
      index,
      clock,
      text,
      weekStart: weekStart ?? firstDayOfWeek(locale),
      startMinutes: parseTime(startTime) ?? 0,
      slotMinutes,
      views,
      today,
    }),
    [index, clock, text, weekStart, locale, startTime, slotMinutes, views, today],
  )
  return { model, locale }
}

type BodyProps = CalendarScope &
  Pick<EventCalendarProps, "label" | "maxLanes"> & {
    narrow: boolean
    now: number | undefined
    today: number | null
  }

function CalendarBody({ label, maxLanes, narrow, now, today, handle, model }: BodyProps) {
  const scope = { handle, model }
  const { clock, weekStart, text } = model
  const view = useCalendarState(handle, viewOf)
  const date = useCalendarState(handle, dateOf)
  const onPhone = narrow && view !== CalendarView.list
  const readDay = onPhone ? dayOf : dateOf
  const day = dayNumber(useCalendarState(handle, readDay))
  const period = useMemo(() => periodOf(view, date, weekStart), [view, date, weekStart])
  const days = useMemo(() => clock.days(period.first, period.count), [clock, period])
  const oneDay = useMemo(() => clock.days(day, 1), [clock, day])
  const name = `${label}, ${text.title(period, date)}`

  if (view === CalendarView.list)
    return <CalendarList {...scope} days={days} today={today} label={name} narrow={narrow} />
  if (view === CalendarView.month) {
    return (
      <>
        <CalendarMonth {...scope} days={days} period={period} today={today} label={name} dots={narrow} />
        {narrow && <CalendarDayList {...scope} day={oneDay[0]!} />}
      </>
    )
  }
  const strips = narrow && days.length > 1
  const shown = strips ? oneDay : days
  return (
    <>
      {strips ? (
        <CalendarDayStrip {...scope} days={days} today={today} label={name} />
      ) : (
        <CalendarDayNames {...scope} days={days} today={today} />
      )}
      <CalendarAllDay {...scope} days={shown} label={text.labels.allDay} />
      <CalendarHours
        {...scope}
        days={shown}
        maxLanes={maxLanes}
        now={now}
        label={name}
        swipe={narrow ? "day" : undefined}
      />
    </>
  )
}

const instantOfNow = (now: CalendarTime | undefined) => {
  if (now === undefined) return undefined
  const time = isPlainDay(now) ? Number.NaN : new Date(now).getTime()
  return Number.isNaN(time) ? undefined : time
}

/**
 * A full calendar: a month of days, a week or a day of hours, or a list. Events at the same time share the width while
 * each can still be read, and become a list of names beyond that. Events drag to another time and stretch to last
 * longer, a press or a drag over empty time adds one, and everything works from the keyboard, by touch and for agents.
 */
function EventCalendar({
  label,
  events,
  views,
  timeZone,
  locale: localeProp,
  weekStart,
  startTime,
  slotMinutes,
  maxLanes,
  now: nowProp,
  renderDetails,
  toolbar,
  header = true,
  labels,
  date: dateProp,
  defaultDate,
  onDateChange,
  view: viewProp,
  defaultView,
  onViewChange,
  allow,
  onEventChange,
  onCreate,
  onCompose,
  onRemove,
  onRestore,
  onSeriesChange,
  onOpen,
  className,
  ...props
}: EventCalendarProps) {
  const [pending, setPending] = useState<PendingEvents>(noPending)
  const { model, locale } = useCalendarModel(
    { events, views, timeZone, locale: localeProp, weekStart, startTime, slotMinutes, labels },
    pending,
  )
  const handle = usePrimitive(eventCalendar, {
    model,
    onPendingChange: setPending,
    date: dateProp,
    defaultDate,
    onDateChange,
    view: viewProp,
    defaultView,
    onViewChange,
    allow,
    onEventChange,
    onCreate,
    onCompose,
    onRemove,
    onRestore,
    onSeriesChange,
    onOpen,
  })
  const fixedNow = instantOfNow(nowProp)
  const now = useCalendarNow(fixedNow)
  const today = now === null ? null : model.clock.dayOf(now)
  const view = useCalendarState(handle, viewOf)
  const date = useCalendarState(handle, dateOf)
  const period = useMemo(() => periodOf(view, date, model.weekStart), [view, date, model.weekStart])
  const visible = useMemo(
    () => ({ ...model, index: model.index.within(model.clock.days(period.first, period.count)) }),
    [model, period],
  )
  const { narrow, ref: measure } = useNarrowCalendar()
  const canCreate = onCreate !== undefined || onCompose !== undefined

  const shape = { "data-narrow": narrow ? "" : undefined, "data-view": view }
  return usePart(
    handle,
    "root",
    {},
    {
      ...props,
      "aria-label": label,
      ...shape,
      className: className ? cn(rootClassName, className) : rootClassName,
      children: (
        <>
          {header && (
            <CalendarHeader
              handle={handle}
              model={model}
              period={period}
              date={date}
              today={today === null ? null : plainDay(today)}
              canCreate={canCreate}
              narrow={narrow}
              locale={locale}
              toolbar={toolbar}
            />
          )}
          <div
            ref={measure}
            data-slot="event-calendar-surface"
            className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-surface border border-border bg-card shadow-surface"
          >
            <CalendarBody
              handle={handle}
              model={visible}
              label={label}
              maxLanes={maxLanes}
              narrow={narrow}
              now={fixedNow}
              today={today}
            />
            <CalendarNotice handle={handle} model={visible} />
          </div>
          {(onEventChange ?? onSeriesChange) && <EventHint handle={handle} model={visible} />}
          <CalendarPopups
            handle={handle}
            model={visible}
            locale={locale}
            canRemove={onRemove !== undefined}
            canChangeSeries={onSeriesChange !== undefined}
            canExpand={onCompose !== undefined}
            renderDetails={renderDetails}
          />
          {onSeriesChange && (
            <Suspense fallback={null}>
              <CalendarScopeDialog handle={handle} model={visible} />
            </Suspense>
          )}
          {(onRemove ?? onSeriesChange) && (
            <RemovalRoot
              aria-label={label}
              data-agent-confirm={model.text.labels.removing}
              onRemove={(id, scope, event) => handle.api.removeEvent(id, event, scope)}
              hidden
            />
          )}
        </>
      ),
    },
  )
}

export { applySeriesChange, CalendarReason, CalendarView, EventCalendar, english as eventCalendarLabels }
export type {
  CalendarChangeDetails,
  CalendarSeriesChange,
  CalendarDraft,
  CalendarEvent,
  CalendarEventChange,
  CalendarPermission,
  CalendarTime,
  CalendarTimes,
  EventCalendarLabels,
  EventCalendarProps,
}
