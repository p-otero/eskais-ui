import { usePart } from "@ui-sdk/react/primitive"
import { memo, useCallback, useMemo } from "react"

import type { ZoneDay } from "@/components/ui/event-calendar-clock"
import { timedWithin, type EventIndex, type IndexedEvent } from "@/components/ui/event-calendar-index"
import { daysCovered } from "@/components/ui/event-calendar-lanes"
import { dayNumberClassName } from "@/components/ui/event-calendar-month"
import { eventKey } from "@/components/ui/event-calendar-state"
import { dotTone, eventTone } from "@/components/ui/event-calendar-styles"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useOpeningRow } from "@/components/ui/use-event-calendar-scroll"
import type { CalendarScope } from "@/components/ui/use-event-calendar-state"
import { SegmentType, useVirtualRows } from "@/components/ui/virtual-rows"
import { cn } from "@/lib/utils"

type ListRow = { key: string; day: number; entry: IndexedEvent; first: boolean }

/** Everything on a day, what lasts all day first. */
function entriesOn(index: EventIndex, day: ZoneDay): IndexedEvent[] {
  const whole = index.allDay.filter((entry) => daysCovered([day], entry) !== null)
  return [...whole, ...timedWithin(index, day.start, day.end)]
}

function listRows(index: EventIndex, days: readonly ZoneDay[]): ListRow[] {
  return days.flatMap((day): ListRow[] => {
    return entriesOn(index, day).map((entry, at) => ({
      key: eventKey(day.day, entry.event.id),
      day: day.day,
      entry,
      first: at === 0,
    }))
  })
}

function timeOn(day: number, entry: IndexedEvent, { text, clock }: CalendarScope["model"]) {
  if (entry.allDay || clock.dayOf(entry.start) < day) return text.labels.allDay
  return clock.dayOf(entry.end - 1) === day ? text.times(entry) : text.timeAt(entry.start)
}

type ListEventProps = CalendarScope & {
  entry: IndexedEvent
  day: number
  first: boolean
  /** In a popover, where every line is a tab stop. */
  inPopup?: boolean
}

/** An event as a line of a list: its time, its dot, its title. */
function ListEvent({ handle, model, entry, day, first, inPopup = false }: ListEventProps) {
  const { text } = model
  const { event } = entry
  const isLong = entry.allDay && entry.end > entry.start
  const time = timeOn(day, entry, model)
  const detail = isLong ? text.times(entry) : event.description
  return usePart(
    handle,
    inPopup ? "listed" : "event",
    { value: inPopup ? event.id : eventKey(day, event.id), first },
    {
      "aria-label": text.lineName(entry, { time, detail }),
      className:
        "flex min-h-control w-full cursor-pointer items-center gap-items rounded-control px-inset-item text-start text-body-sm outline-none select-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset pointer-coarse:min-h-(--control-height-touch)",
      children: (
        <>
          <span className="w-(--calendar-list-time) shrink-0 truncate text-muted-foreground tabular-nums">{time}</span>{" "}
          <span className={`flex shrink-0 before:size-2 before:rounded-full ${dotTone[eventTone(event.tone)]}`} />
          <span className="min-w-0 truncate font-medium">{event.title || text.labels.untitled}</span>{" "}
          <span className="min-w-0 flex-1 basis-0 truncate text-end text-caption text-muted-foreground">{detail}</span>
        </>
      ),
    },
  )
}

type DayNameProps = Pick<CalendarScope, "model"> & { day: number; isToday: boolean; narrow: boolean }

function DayName({ model: { text }, day, isToday, narrow }: DayNameProps) {
  return (
    <h3
      aria-label={text.dayLong(day)}
      className={cn("flex items-center gap-inline", narrow && "px-inset-item pt-items")}
    >
      <span className={dayNumberClassName(isToday)}>{text.dayOfMonth(day)}</span>
      <span className="truncate text-caption text-muted-foreground">{text.weekday(day, "long")}</span>
    </h3>
  )
}

type ListProps = CalendarScope & { days: readonly ZoneDay[]; today: number | null; label: string; narrow: boolean }

const eventPx = 40
const dayNamePx = 36

/** The period's events by day, all of them, with the days that have none left out. */
const CalendarList = memo(function CalendarList({ days, today, label, narrow, ...scope }: ListProps) {
  const { model } = scope
  const rows = useMemo(() => listRows(model.index, days), [model.index, days])
  const keyAt = useCallback((at: number) => rows[at]?.key ?? String(at), [rows])
  const estimate = useCallback(
    (at: number) => (narrow && rows[at]?.first ? eventPx + dayNamePx : eventPx),
    [rows, narrow],
  )
  const { anchor, segments, measureElement, scrollToIndex } = useVirtualRows({
    count: rows.length,
    estimateSize: estimate,
    getKey: keyAt,
  })
  const opening = useOpeningRow(today === null ? 0 : rows.findIndex(({ day }) => day >= today), scrollToIndex)
  return (
    <ScrollArea key={days[0]!.day} className="flex min-h-0 flex-1 flex-col">
      <ScrollAreaViewport className="min-h-0 flex-1">
        <div ref={opening}>
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow */}
          <div ref={anchor} role="group" aria-label={label}>
            {rows.length === 0 && (
              <p className="py-inset-surface text-center text-body-sm text-muted-foreground">
                {model.text.labels.noEvents}
              </p>
            )}
            {segments.map((segment) => {
              if (segment.type === SegmentType.gap) {
                return <div key={segment.key} aria-hidden="true" style={{ height: segment.size }} />
              }
              const row = rows[segment.index]
              if (!row) return null
              const { first, day, entry } = row
              const name = first && <DayName model={model} day={day} isToday={day === today} narrow={narrow} />
              return (
                <div
                  key={row.key}
                  ref={measureElement}
                  data-index={segment.index}
                  className={cn(
                    "px-inline py-px",
                    !narrow && "flex items-center",
                    first && segment.index > 0 && "border-t border-border/70",
                  )}
                >
                  {narrow ? name : <div className="w-40 shrink-0 ps-inline">{name}</div>}
                  <ListEvent {...scope} entry={entry} day={day} first={first} />
                </div>
              )
            })}
          </div>
        </div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>
  )
})

type DayListProps = CalendarScope & { day: ZoneDay }

/** A phone's month says what the day pressed holds. */
const CalendarDayList = memo(function CalendarDayList({ day, ...scope }: DayListProps) {
  const { model } = scope
  const entries = useMemo(() => entriesOn(model.index, day), [model.index, day])
  const name = model.text.dayLong(day.day)
  return (
    <ScrollArea className="flex min-h-0 flex-1 flex-col border-t border-border">
      <ScrollAreaViewport className="min-h-0 flex-1">
        {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow */}
        <div role="group" aria-label={name} className="p-inline">
          <h3 className="px-inset-item py-inline text-title-sm">{name}</h3>
          {entries.length === 0 && (
            <p className="px-inset-item py-inset-item text-body-sm text-muted-foreground">
              {model.text.labels.noEvents}
            </p>
          )}
          {entries.map((entry, at) => (
            <ListEvent key={entry.event.id} {...scope} entry={entry} day={day.day} first={at === 0} />
          ))}
        </div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>
  )
})

export { CalendarDayList, CalendarList, entriesOn, ListEvent }
