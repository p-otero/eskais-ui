import { usePart } from "@ui-sdk/react/primitive"
import { memo, useMemo, useState, type CSSProperties } from "react"

import { plainDay, weekdayOf, type ZoneDay } from "@/components/ui/event-calendar-clock"
import { EventLook, EventPart, MorePart, ResizeHandle } from "@/components/ui/event-calendar-event"
import type { IndexedEvent } from "@/components/ui/event-calendar-index"
import type { WeekBar, WeekCell } from "@/components/ui/event-calendar-lanes"
import { barsWithin, createWeekLayout, type WeekRow } from "@/components/ui/event-calendar-layout"
import { daysPerWeek, type CalendarPeriod } from "@/components/ui/event-calendar-period"
import { dotTone, eventTone } from "@/components/ui/event-calendar-styles"
import { useMeasured } from "@/components/ui/use-event-calendar-size"
import { draftOf, useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"

const rowStep = "(var(--calendar-row) + 2px)"
const guessedRows = 4
const allDayRows = 3

const surfaceData = (first: number, rows: number, swipe: string | undefined) => ({
  "data-calendar-surface": "days",
  "data-first": first,
  "data-columns": daysPerWeek,
  "data-rows": rows,
  "data-calendar-swipe": swipe,
})

const isWeekend = (day: number) => weekdayOf(day) % 6 === 0

const barStyle = (bar: WeekBar) => ({
  top: `calc(${rowStep} * ${String(bar.lane)})`,
  insetInlineStart: bar.startsHere ? "2px" : "0px",
  width: `calc(${String(bar.days * 100)}% + ${String(bar.days - 1)}px - ${String((bar.startsHere ? 2 : 0) + (bar.endsHere ? 3 : 0))}px)`,
})

function barEnds(bars: readonly WeekBar[]) {
  const ends = new Map<string, CSSProperties>()
  for (const bar of bars) {
    const { event, allDay } = bar.entry
    if (!allDay || !bar.endsHere || event.locked) continue
    const top = `calc(${rowStep} * ${String(bar.lane)} + var(--calendar-row) / 2)`
    const insetInlineStart = `calc(${String(bar.days * 100)}% - var(--control-height-touch) / 2)`
    ends.set(event.id, { top, insetInlineStart, width: "var(--control-height-touch)" })
  }
  return ends
}

function CellEvents({ cell, day, ...scope }: CalendarScope & { cell: WeekCell; day: number }) {
  return (
    <>
      {cell.bars.map((bar, at) => (
        <EventPart
          key={bar.key}
          {...scope}
          entry={bar.entry}
          day={day}
          first={at === 0}
          look={EventLook.bar}
          style={barStyle(bar)}
          startsHere={bar.startsHere}
          endsHere={bar.endsHere}
        />
      ))}
      {cell.shown.map((entry, at) => (
        <EventPart
          key={entry.event.id}
          {...scope}
          entry={entry}
          day={day}
          first={at === 0 && cell.bars.length === 0}
          look={EventLook.row}
        />
      ))}
      {cell.bars.length > 0 && <ResizeHandle {...scope} day={day} boxes={barEnds(cell.bars)} />}
      {cell.hidden > 0 && (
        <MorePart
          {...scope}
          day={day}
          id="more"
          first={cell.bars.length + cell.shown.length === 0}
          ids={null}
          count={cell.hidden}
        />
      )}
    </>
  )
}

function dayNumberClassName(isToday: boolean) {
  const base =
    "flex size-(--calendar-number) shrink-0 items-center justify-center rounded-full text-body-sm tabular-nums"
  return isToday ? `${base} bg-primary font-medium text-primary-foreground` : base
}

/** On a phone the filled number is the day pressed, and today has a ring until it is. */
function pickedNumberClassName(isToday: boolean) {
  const picked =
    "group-data-active/day:bg-primary group-data-active/day:font-medium group-data-active/day:text-primary-foreground"
  return `${dayNumberClassName(false)} ${picked} ${isToday ? "font-semibold ring-1 ring-primary ring-inset" : ""}`
}

function DraftDays({
  handle,
  first,
  rows,
  columns,
}: Pick<CalendarScope, "handle"> & { first: number; rows: number; columns: number }) {
  const draft = useCalendarState(handle, draftOf)
  if (!draft?.allDay) return null
  const last = rows * columns - 1
  const [from, to] = [Math.max(0, draft.start - first), Math.min(last, draft.end - first)]
  return Array.from({ length: rows }, (_, row) => {
    const [start, end] = [Math.max(from, row * columns), Math.min(to, (row + 1) * columns - 1)]
    if (start > end) return null
    return (
      <div
        key={row}
        data-slot="event-calendar-draft"
        style={{
          top: `${String((row / rows) * 100)}%`,
          height: `${String(100 / rows)}%`,
          insetInlineStart: `${String(((start % columns) / columns) * 100)}%`,
          width: `${String(((end - start + 1) / columns) * 100)}%`,
        }}
        className="pointer-events-none absolute rounded-(--calendar-block-radius) bg-primary/8 ring-2 ring-primary/40 ring-inset"
      />
    )
  })
}

type DayCellProps = CalendarScope & {
  cell: WeekCell
  day: number
  entries: readonly IndexedEvent[]
  isOutside: boolean
  isToday: boolean
}

const numberData = { "data-calendar-day-number": "" }

function DayCell({ cell, day, entries, isOutside, isToday, ...scope }: DayCellProps) {
  const { handle, model } = scope
  const { text } = model
  return usePart(
    handle,
    "day",
    { value: plainDay(day), picks: false },
    {
      "aria-label": `${text.dayLong(day)}, ${text.labels.eventCount(entries.length)}`,
      "aria-current": isToday ? "date" : undefined,
      className: `relative flex min-h-0 min-w-0 flex-col border-s border-border/70 outline-none first:border-s-0 focus-visible:item-highlight focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${isWeekend(day) ? "bg-muted/40" : ""} ${isOutside ? "text-muted-foreground" : ""}`,
      children: (
        <>
          <span
            {...numberData}
            className={`m-control-inset cursor-pointer hover:bg-accent ${dayNumberClassName(isToday)}`}
          >
            {text.dayOfMonth(day)}
          </span>
          {entries.length > 0 && (
            <div
              style={cell.lanes > 0 ? { paddingTop: `calc(${rowStep} * ${String(cell.lanes)})` } : undefined}
              className="relative flex flex-col gap-control-inset"
            >
              <CellEvents {...scope} cell={cell} day={day} />
            </div>
          )}
        </>
      ),
    },
  )
}

const mostDots = 3

function DotCell({ day, entries, isOutside, isToday, handle, model: { text } }: DayCellProps) {
  return usePart(
    handle,
    "day",
    { value: plainDay(day), picks: true },
    {
      "aria-label": `${text.dayLong(day)}, ${text.labels.eventCount(entries.length)}`,
      "aria-current": isToday ? "date" : undefined,
      className: `group/day flex min-h-(--calendar-dot-cell) min-w-0 flex-1 cursor-pointer flex-col items-center gap-px py-px outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${isOutside ? "text-muted-foreground" : ""}`,
      children: (
        <>
          <span className={pickedNumberClassName(isToday)}>{text.dayOfMonth(day)}</span>
          <span className="flex h-1.5 gap-control-inset">
            {entries.slice(0, mostDots).map(({ event }) => (
              <span
                key={event.id}
                className={`flex before:size-1.5 before:rounded-full ${dotTone[eventTone(event.tone)]}`}
              />
            ))}
          </span>
        </>
      ),
    },
  )
}

type WeekRowProps = CalendarScope & { week: WeekRow; period: CalendarPeriod; today: number | null; dots: boolean }

const WeekRowView = memo(function WeekRowView({ week, period, today, dots, ...scope }: WeekRowProps) {
  const Cell = dots ? DotCell : DayCell
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
    <div role="row" className={dots ? "flex" : "grid min-h-0 grid-cols-7 border-t border-border/70 first:border-t-0"}>
      {week.days.map(({ day }, at) => (
        <Cell
          key={day}
          {...scope}
          cell={week.cells[at]!}
          day={day}
          entries={week.entries[at]!}
          isOutside={day < period.from || day > period.to}
          isToday={day === today}
        />
      ))}
    </div>
  )
})

function WeekdayNames({
  model: { text },
  days,
  narrow,
}: CalendarScope & { days: readonly ZoneDay[]; narrow: boolean }) {
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
      role="row"
      className={`grid grid-cols-7 border-b border-border text-caption text-muted-foreground ${narrow ? "text-center" : ""}`}
    >
      {days.slice(0, daysPerWeek).map(({ day }) => (
        <span
          key={day}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
          role="columnheader"
          aria-label={text.weekday(day, "long")}
          className={narrow ? "py-inset-chip" : "truncate px-inset-item py-inline"}
        >
          {text.weekday(day, narrow ? "narrow" : "short")}
        </span>
      ))}
    </div>
  )
}

const roomFor = (weeks: number) => (surface: HTMLElement, box: DOMRectReadOnly) => {
  const ruler = surface.querySelector<HTMLElement>("[data-calendar-ruler]")
  if (!ruler) return guessedRows
  const [number, row] = [ruler.offsetWidth, ruler.offsetHeight]
  return Math.max(1, Math.floor((box.height / weeks - number - 1) / row))
}

type MonthProps = CalendarScope & {
  days: readonly ZoneDay[]
  period: CalendarPeriod
  today: number | null
  label: string
  /** A phone's: a small grid of dots. */
  dots: boolean
}

/** A month of weeks: bars over the days they take, timed events as lines, and a count of what doesn't fit. */
const CalendarMonth = memo(function CalendarMonth({ days, period, today, label, dots, ...scope }: MonthProps) {
  const { handle, model } = scope
  const weekCount = days.length / daysPerWeek
  const read = useMemo(() => roomFor(weekCount), [weekCount])
  const [room, surface] = useMeasured(read, guessedRows)
  const [layout] = useState(() => createWeekLayout({ withTimed: true }))
  const rows = dots ? Number.POSITIVE_INFINITY : room
  const weeks = useMemo(() => layout(days, model.index, rows), [layout, days, model.index, rows])
  return usePart(
    handle,
    "grid",
    {},
    {
      "aria-label": label,
      className: `flex min-h-0 flex-col ${dots ? "" : "flex-1"}`,
      children: (
        <>
          <WeekdayNames {...scope} days={days} narrow={dots} />
          <div
            ref={surface}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
            role="rowgroup"
            data-slot="event-calendar-days"
            {...surfaceData(days[0]!.day, weeks.length, dots ? "period" : undefined)}
            className={`relative min-h-0 ${dots ? "flex touch-pan-y flex-col py-inset-chip" : "grid flex-1 auto-rows-fr"}`}
          >
            {weeks.map((week) => (
              <WeekRowView key={week.days[0]!.day} {...scope} week={week} period={period} today={today} dots={dots} />
            ))}
            {!dots && <DraftDays handle={handle} first={days[0]!.day} rows={weeks.length} columns={daysPerWeek} />}
            {!dots && (
              <div
                data-calendar-layer=""
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 cursor-grabbing"
              >
                <span
                  data-calendar-ruler=""
                  style={{ width: "calc(var(--calendar-number) + 4px)", height: `calc${rowStep}` }}
                  className="invisible absolute"
                />
              </div>
            )}
          </div>
        </>
      ),
    },
  )
})

type AllDayProps = CalendarScope & { days: readonly ZoneDay[]; label: string }

/** A week's events that last all day or longer, over its hours; nothing without any. */
const CalendarAllDay = memo(function CalendarAllDay({ days, label, ...scope }: AllDayProps) {
  const { handle, model } = scope
  const [layout] = useState(() => createWeekLayout({ withTimed: false }))
  const week = useMemo(() => layout(days, model.index, allDayRows)[0], [layout, days, model.index])
  const hasBars = useMemo(() => barsWithin(model.index, days).length > 0, [model.index, days])
  const isShown = week !== undefined && hasBars
  if (!isShown) return null
  const rows = Math.max(...week.cells.map(({ lanes, hidden }) => lanes + (hidden > 0 ? 1 : 0)))
  return (
    <div className="flex border-b border-border">
      <span className="w-(--calendar-gutter) shrink-0 self-center pe-inline text-end text-caption text-muted-foreground">
        {label}
      </span>
      <div
        {...surfaceData(days[0]!.day, 1, undefined)}
        data-columns={days.length}
        style={{ height: `calc(${rowStep} * ${String(rows)} + 4px)` }}
        className="relative flex min-w-0 flex-1 py-control-inset"
      >
        {week.cells.map((cell, at) => {
          const { day } = days[at]!
          return (
            <div
              key={day}
              // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
              role="group"
              aria-label={`${label}, ${model.text.dayLong(day)}`}
              style={cell.lanes > 0 ? { paddingTop: `calc(${rowStep} * ${String(cell.lanes)})` } : undefined}
              className="relative min-w-0 flex-1 border-s border-transparent"
            >
              <CellEvents {...scope} cell={cell} day={day} />
            </div>
          )
        })}
        <DraftDays handle={handle} first={days[0]!.day} rows={1} columns={days.length} />
        <div
          data-calendar-layer=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 cursor-grabbing"
        />
      </div>
    </div>
  )
})

export { CalendarAllDay, CalendarMonth, dayNumberClassName, pickedNumberClassName }
