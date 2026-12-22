import { usePart } from "@ui-sdk/react/primitive"
import { memo, useCallback, useMemo, useState, type CSSProperties } from "react"

import { plainDay, wallMinutes, weekdayOf, type ZoneDay } from "@/components/ui/event-calendar-clock"
import { EventLook, EventPart, MorePart, ResizeHandle } from "@/components/ui/event-calendar-event"
import { DayBlockKind, type BusyBlock, type DayBlock } from "@/components/ui/event-calendar-lanes"
import { createColumnLayout, type DayColumn } from "@/components/ui/event-calendar-layout"
import { slotKey } from "@/components/ui/event-calendar-period"
import type { EventCalendarState } from "@/components/ui/event-calendar-state"
import { softTone } from "@/components/ui/event-calendar-styles"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useCalendarNow } from "@/components/ui/use-event-calendar-now"
import { useOpeningLine } from "@/components/ui/use-event-calendar-scroll"
import { rootFontPx, useMeasured } from "@/components/ui/use-event-calendar-size"
import { draftOf, useCalendarState, type CalendarScope } from "@/components/ui/use-event-calendar-state"

const hours = Array.from({ length: 23 }, (_, index) => index + 1)
const hour = (minutes: number) => `calc(var(--calendar-hour) * ${String(minutes / 60)})`
const depthInset = 0.75
const readableLaneRem = 5
const mostLanes = 6
const listRem = 13
const readableLanes = (columnRem: number) => Math.max(1, Math.floor(columnRem / readableLaneRem))
const guessedWeekDayRem = 11
const guessedDayRem = 60
const linesPerHour = 3.2
const linesOf = ({ from, to }: DayBlock) => Math.floor(((to - from) / 60) * linesPerHour)

const surfaceData = (first: number, columns: number, swipe: string | undefined) => ({
  "data-calendar-surface": "hours",
  "data-first": first,
  "data-columns": columns,
  "data-rows": 1,
  "data-calendar-swipe": swipe,
})

const startInset = (depth: number) => (depth === 0 ? "0px" : `${String(depth * depthInset)}rem`)

function boxOf(block: DayBlock) {
  const { from, to, depth } = block
  const [lane, lanes, span] = block.kind === DayBlockKind.event ? [block.lane, block.lanes, block.span] : [0, 1, 1]
  const inset = startInset(depth)
  return {
    top: hour(from),
    height: `calc(${hour(to - from)} - 1px)`,
    insetInlineStart:
      lanes === 1 ? `calc(${inset} + 2px)` : `calc((100% - ${inset}) * ${String(lane / lanes)} + ${inset} + 2px)`,
    width: `calc((100% - ${inset}) * ${String(span / lanes)} - 5px)`,
  }
}

function BusyPart({ block, day, first, ...scope }: CalendarScope & { block: BusyBlock; day: number; first: boolean }) {
  const { entries, shown, hidden, key } = block
  const inline = block.rows === 1 && block.columns === 1 && hidden > 0
  const lines = `repeat(${String(block.rows)}, calc((100% - 2px) / ${String(block.rows)}))`
  return (
    <div
      data-slot="event-calendar-busy"
      style={{ ...boxOf(block), gridTemplateRows: inline ? undefined : lines }}
      className={`absolute z-20 overflow-hidden rounded-(--calendar-block-radius) border border-border bg-card ${inline ? "flex items-center" : "grid auto-cols-fr grid-flow-col content-start gap-x-items"}`}
    >
      {shown.map((entry, at) => (
        <EventPart
          key={entry.event.id}
          {...scope}
          entry={entry}
          day={day}
          first={first && at === 0}
          look={EventLook.row}
          className="h-full! max-h-(--calendar-hour)"
          endsHere={false}
        />
      ))}
      {hidden > 0 && (
        <MorePart
          {...scope}
          day={day}
          id={key}
          first={false}
          ids={entries.map(({ event }) => event.id)}
          count={hidden}
          className={inline ? "w-auto! shrink-0" : "h-full!"}
        />
      )}
    </div>
  )
}

function endsOf(blocks: readonly DayBlock[]) {
  const ends = new Map<string, CSSProperties>()
  for (const block of blocks) {
    if (block.kind !== DayBlockKind.event || !block.endsHere || block.entry.event.locked) continue
    const { insetInlineStart, width } = boxOf(block)
    ends.set(block.entry.event.id, { top: hour(block.to), insetInlineStart, width })
  }
  return ends
}

function DraftBlock({ handle, model, day }: CalendarScope & { day: ZoneDay }) {
  const draft = useCalendarState(handle, draftOf)
  if (!draft || draft.allDay || draft.start >= day.end || draft.end <= day.start) return null
  const from = Math.max(0, wallMinutes(day, Math.max(draft.start, day.start)))
  const to = draft.end >= day.end ? 1440 : wallMinutes(day, draft.end)
  return (
    <div
      data-slot="event-calendar-draft"
      style={{ top: hour(from), height: `calc(${hour(to - from)} - 1px)` }}
      className={`pointer-events-none absolute inset-x-control-inset z-10 overflow-hidden rounded-(--calendar-block-radius) border px-(--calendar-block-inset) text-caption leading-(--calendar-line) ring-2 ring-primary ${softTone.info}`}
    >
      <span className="block truncate font-medium">{model.text.labels.newEvent}</span>
      <span className="block truncate tabular-nums opacity-85">{model.text.times(draft)}</span>
    </div>
  )
}

const DayColumnView = memo(function DayColumnView({ column, ...scope }: CalendarScope & { column: DayColumn }) {
  const { day, blocks, count } = column
  const { text } = scope.model
  const weekend = weekdayOf(day.day) % 6 === 0
  const boxes = useMemo(() => endsOf(blocks), [blocks])
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
      role="group"
      aria-label={`${text.dayLong(day.day)}, ${text.labels.eventCount(count)}`}
      data-slot="event-calendar-column"
      className={`relative min-w-0 flex-1 border-s border-border/70 ${weekend ? "bg-muted/40" : ""}`}
    >
      {blocks.map((block, at) =>
        block.kind === DayBlockKind.event ? (
          <EventPart
            key={block.key}
            {...scope}
            entry={block.entry}
            day={day.day}
            first={at === 0}
            look={EventLook.block}
            style={boxOf(block)}
            className={linesOf(block) < 2 ? "flex-row! items-center! gap-inline" : undefined}
            withTime={block.lanes <= mostLanes}
            titleLines={linesOf(block) - 1}
            isShared={block.span < block.lanes}
            startsHere={block.startsHere}
            endsHere={block.endsHere}
          />
        ) : (
          <BusyPart key={block.key} {...scope} block={block} day={day.day} first={at === 0} />
        ),
      )}
      <ResizeHandle {...scope} day={day.day} boxes={boxes} />
      <DraftBlock {...scope} day={day} />
    </div>
  )
})

const minutesState = ({ minutes }: EventCalendarState) => minutes

// Perf: of the three rows of slots around the tab stop, an arrow renders only the row it brings in.
const SlotCell = memo(function SlotCell({
  handle,
  model,
  day,
  minutes,
}: CalendarScope & { day: number; minutes: number }) {
  return usePart(
    handle,
    "slot",
    { value: slotKey(plainDay(day), minutes) },
    {
      "aria-label": `${model.text.dayLong(day)}, ${model.text.time(minutes)}`,
      className:
        "h-full min-w-0 flex-1 rounded-(--calendar-row-radius) outline-none focus-visible:item-highlight focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
    },
  )
})

function SlotGrid({ handle, model, days, label }: CalendarScope & { days: readonly ZoneDay[]; label: string }) {
  const minutes = useCalendarState(handle, minutesState)
  const { slotMinutes } = model
  const rows = [minutes - slotMinutes, minutes, minutes + slotMinutes].filter((at) => at >= 0 && at < 1440)
  return usePart(
    handle,
    "grid",
    {},
    {
      "aria-label": label,
      "aria-rowcount": Math.ceil(1440 / slotMinutes),
      "aria-colcount": days.length,
      className: "pointer-events-none absolute inset-0",
      children: rows.map((at) => (
        <div
          key={at}
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a grid of absolute and flex boxes, which table elements and a fieldset do not allow
          role="row"
          aria-rowindex={Math.floor(at / slotMinutes) + 1}
          style={{ top: hour(at), height: hour(slotMinutes) }}
          className="absolute inset-x-0 flex"
        >
          {days.map((day) => (
            <SlotCell key={day.day} handle={handle} model={model} day={day.day} minutes={at} />
          ))}
        </div>
      )),
    },
  )
}

function NowLine({ days, now }: { days: readonly ZoneDay[]; now: number | undefined }) {
  const time = useCalendarNow(now)
  const at = time === null ? -1 : days.findIndex(({ start, end }) => time >= start && time < end)
  if (time === null || at === -1) return null
  const share = 100 / days.length
  return (
    <div
      aria-hidden="true"
      data-slot="event-calendar-now"
      style={{
        top: hour(wallMinutes(days[at]!, time)),
        insetInlineStart: `${String(at * share)}%`,
        width: `${String(share)}%`,
      }}
      // oxlint-disable-next-line p-otero/spacing-tokens -- centres the dot on the start of the 2px line
      className="pointer-events-none absolute z-10 h-0.5 -translate-y-px bg-primary before:absolute before:-start-1 before:-top-0.75 before:size-2 before:rounded-full before:bg-primary"
    />
  )
}

export const CalendarSwipe = { day: "day", period: "period" } as const
export type CalendarSwipe = (typeof CalendarSwipe)[keyof typeof CalendarSwipe]

type HoursProps = CalendarScope & {
  days: readonly ZoneDay[]
  maxLanes: number | undefined
  now: number | undefined
  label: string
  /** What a swipe changes on a phone. */
  swipe?: CalendarSwipe | undefined
}

/** Days side by side over their hours. */
const CalendarHours = memo(function CalendarHours({ days, maxLanes, now, label, swipe, ...scope }: HoursProps) {
  const { model } = scope
  const count = days.length
  const readWidth = useCallback(
    (el: HTMLElement, { width }: DOMRectReadOnly) => readableLanes(width / count / rootFontPx(el)),
    [count],
  )
  const [fitting, surface] = useMeasured(readWidth, readableLanes(count === 1 ? guessedDayRem : guessedWeekDayRem))
  const lanes = maxLanes ?? Math.min(mostLanes, fitting)
  const lists = Math.max(1, Math.floor((fitting * readableLaneRem) / listRem))
  const [layout] = useState(createColumnLayout)
  const columns = useMemo(() => layout(days, model.index, lanes, lists), [layout, days, model.index, lanes, lists])
  const opening = useOpeningLine()
  return (
    <ScrollArea className="flex min-h-0 flex-1 flex-col">
      <ScrollAreaViewport className="min-h-0 flex-1 scroll-py-(--calendar-hour)">
        <div className="relative flex" style={{ height: hour(1440) }}>
          <div aria-hidden="true" className="relative w-(--calendar-gutter) shrink-0">
            {hours.map((at) => (
              <span
                key={at}
                style={{ top: hour(at * 60) }}
                className="absolute end-0 -translate-y-1/2 pe-inline text-caption whitespace-nowrap text-muted-foreground tabular-nums"
              >
                {model.text.shortTime(at * 60)}
              </span>
            ))}
            <span
              ref={opening}
              style={{ top: `calc(${hour(model.startMinutes)} - 0.75rem)` }}
              className="absolute size-px"
            />
          </div>
          <div
            ref={surface}
            {...surfaceData(days[0]!.day, count, swipe)}
            data-slot="event-calendar-hours"
            // oxlint-disable-next-line shadcn/no-arbitrary-values -- the hour lines, drawn as one background so they add no elements
            className="relative flex min-w-0 flex-1 bg-size-[100%_var(--calendar-hour)] bg-[linear-gradient(to_bottom,color-mix(in_oklab,var(--border)_70%,transparent)_1px,transparent_1px)] data-calendar-swipe:touch-pan-y"
          >
            <SlotGrid {...scope} days={days} label={label} />
            {columns.map((column) => (
              <DayColumnView key={column.day.day} {...scope} column={column} />
            ))}
            <NowLine days={days} now={now} />
            <div
              data-calendar-layer=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 cursor-grabbing"
            />
          </div>
        </div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
    </ScrollArea>
  )
})

export { CalendarHours }
