"use client"

import { usePart, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import type { ComponentProps, ReactNode } from "react"
import { PlusIcon } from "lucide-react"

import type { DayScheduleLabels } from "@/components/ui/day-schedule-labels"
import {
  CellKind,
  type BookingCell,
  type DayScheduleBooking,
  type FreeCell,
  type ScheduleCell,
  type ScheduleLayout,
} from "@/components/ui/day-schedule-layout"
import type { daySchedule } from "@/components/ui/day-schedule-primitive"
import { formatTime } from "@/components/ui/day-schedule-time"
import type { Tone } from "@/lib/tone"
import { cn, cssVars } from "@/lib/utils"

type DayScheduleHandle = PrimitiveHandle<typeof daySchedule>

/** What a booking shows, given its times in the locale's clock. */
type RenderBooking = (booking: DayScheduleBooking, times: { start: string; end: string }) => ReactNode

const toneClassName: Record<Tone, string> = {
  neutral: "border-neutral-border bg-neutral-soft text-neutral-soft-foreground",
  info: "border-info-border bg-info-soft text-info-soft-foreground",
  success: "border-success-border bg-success-soft text-success-soft-foreground",
  warning: "border-warning-border bg-warning-soft text-warning-soft-foreground",
  destructive: "border-destructive-border bg-destructive-soft text-destructive-soft-foreground",
  violet: "border-violet-border bg-violet-soft text-violet-soft-foreground",
}

type CellText = { labels: DayScheduleLabels; locale: string | undefined; layout: ScheduleLayout }

function cellName(cell: ScheduleCell, { labels, locale, layout }: CellText) {
  const column = layout.columns[cell.column]?.label
  if (cell.kind === CellKind.booking) {
    const { span, booking } = cell
    return labels.booking({
      title: booking.title,
      start: formatTime(span.start, locale),
      end: formatTime(span.end, locale),
      column,
    })
  }
  const text = { start: formatTime(cell.slot.start, locale), end: formatTime(cell.slot.end, locale), column }
  return cell.disabled ? labels.unavailable(text) : labels.free(text)
}

const firstRow = (layout: ScheduleLayout) => (layout.columns.length > 0 ? 2 : 1)

function placement(cell: ScheduleCell, layout: ScheduleLayout) {
  return cssVars({
    "--schedule-row": cell.row + firstRow(layout),
    "--schedule-rows": cell.rows,
    "--schedule-col": 2 + cell.column * layout.lanes + cell.lane,
    "--schedule-cols": cell.lanes,
  })
}

const placedClassName =
  "row-start-(--schedule-row) row-span-(--schedule-rows) col-start-(--schedule-col) col-span-(--schedule-cols) border-s border-border"

const topLine = (row: number, layout: ScheduleLayout) => (row === 0 && layout.columns.length === 0 ? "" : "border-t")

function FreeSlot({
  handle,
  cell,
  name,
  layout,
  creates,
}: {
  handle: DayScheduleHandle
  cell: FreeCell
  name: string
  layout: ScheduleLayout
  creates: boolean
}) {
  return usePart(
    handle,
    "cell",
    { value: cell.key, kind: cell.kind, disabled: cell.disabled, rows: cell.rows },
    {
      "aria-label": name,
      style: placement(cell, layout),
      className: cn(
        placedClassName,
        topLine(cell.row, layout),
        "group/slot relative flex items-center justify-center outline-none transition-colors duration-micro ease-standard",
        "focus-visible:item-highlight",
        "data-selected:bg-primary data-selected:text-primary-foreground",
        "data-disabled:cursor-not-allowed data-disabled:bg-muted",
        !cell.disabled &&
          "cursor-pointer hover:not-data-selected:bg-accent hover:not-data-selected:text-accent-foreground",
      ),
      children:
        creates && !cell.disabled ? (
          <PlusIcon className="size-4 opacity-0 group-hover/slot:opacity-100 group-focus-visible/slot:opacity-100 group-data-selected/slot:opacity-100" />
        ) : null,
    },
  )
}

function Booking({
  handle,
  cell,
  name,
  layout,
  locale,
  opens,
  renderBooking,
}: {
  handle: DayScheduleHandle
  cell: BookingCell
  name: string
  layout: ScheduleLayout
  locale: string | undefined
  opens: boolean
  renderBooking: RenderBooking | undefined
}) {
  const times = { start: formatTime(cell.span.start, locale), end: formatTime(cell.span.end, locale) }
  return usePart(
    handle,
    "cell",
    { value: cell.key, kind: cell.kind, disabled: false, rows: cell.rows },
    {
      "aria-label": name,
      style: {
        ...placement(cell, layout),
        ...cssVars({
          "--booking-top": `${String(cell.inset.top * 100)}%`,
          "--booking-bottom": `${String(cell.inset.bottom * 100)}%`,
        }),
      },
      className: cn(
        placedClassName,
        topLine(cell.row, layout),
        "group/booking relative outline-none",
        opens && "cursor-pointer",
      ),
      children: (
        <span
          data-slot="day-schedule-booking"
          className={cn(
            "absolute inset-x-px top-(--booking-top) bottom-(--booking-bottom) flex min-h-0 flex-col overflow-hidden rounded-control border border-s-4 px-inset-chip py-inset-chip text-caption",
            "group-focus-visible/booking:item-highlight",
            toneClassName[cell.booking.tone ?? "info"],
          )}
        >
          {renderBooking ? (
            renderBooking(cell.booking, times)
          ) : (
            <>
              <span className="truncate font-medium">{cell.booking.title}</span>
              <span className="truncate tabular-nums">
                <bdi>
                  {times.start} – {times.end}
                </bdi>
              </span>
            </>
          )}
        </span>
      ),
    },
  )
}

function ColumnHeader({
  handle,
  value,
  style,
  className,
  children,
}: {
  handle: DayScheduleHandle
  value: string
  style?: ComponentProps<"div">["style"]
  className: string
  children: ReactNode
}) {
  return usePart(handle, "columnHeader", { value }, { style, className, children })
}

function HeadRow({
  handle,
  layout,
  labels,
}: {
  handle: DayScheduleHandle
  layout: ScheduleLayout
  labels: DayScheduleLabels
}) {
  return usePart(
    handle,
    "row",
    { value: "head" },
    {
      className: "contents",
      children: (
        <>
          <ColumnHeader handle={handle} value="time" className="col-start-1 row-start-1">
            <span className="sr-only">{labels.time}</span>
          </ColumnHeader>
          {layout.columns.map((column, index) => (
            <ColumnHeader
              key={column.id}
              handle={handle}
              value={column.id}
              style={cssVars({ "--schedule-col": 2 + index * layout.lanes, "--schedule-cols": layout.lanes })}
              className="col-start-(--schedule-col) col-span-(--schedule-cols) row-start-1 flex min-w-0 items-center border-s border-border px-inset-item text-body-sm font-medium"
            >
              <span className="truncate">{column.label}</span>
            </ColumnHeader>
          ))}
        </>
      ),
    },
  )
}

function SlotRow({
  handle,
  row,
  layout,
  locale,
  cells,
}: {
  handle: DayScheduleHandle
  row: number
  layout: ScheduleLayout
  locale: string | undefined
  cells: ReactNode
}) {
  const slot = layout.slots[row]
  const header = usePart(
    handle,
    "rowHeader",
    { value: String(row) },
    {
      style: cssVars({ "--schedule-row": row + firstRow(layout) }),
      className: cn(
        "col-start-1 row-start-(--schedule-row) border-border px-inset-item py-inset-chip text-end text-caption text-muted-foreground tabular-nums",
        topLine(row, layout),
      ),
      children: slot ? <bdi>{formatTime(slot.start, locale)}</bdi> : null,
    },
  )
  return usePart(
    handle,
    "row",
    { value: String(row) },
    {
      className: "contents",
      children: (
        <>
          {header}
          {cells}
        </>
      ),
    },
  )
}

function ScheduleGrid({
  handle,
  layout,
  labels,
  locale,
  headingId,
  creates,
  opens,
  renderBooking,
}: {
  handle: DayScheduleHandle
  layout: ScheduleLayout
  labels: DayScheduleLabels
  locale: string | undefined
  headingId: string
  creates: boolean
  opens: boolean
  renderBooking: RenderBooking | undefined
}) {
  const text = { labels, locale, layout }
  const rows = layout.slots.map((_, row) => {
    const cells = layout.cells
      .filter((cell) => cell.row === row)
      .map((cell) =>
        cell.kind === CellKind.free ? (
          <FreeSlot
            key={cell.key}
            handle={handle}
            cell={cell}
            name={cellName(cell, text)}
            layout={layout}
            creates={creates}
          />
        ) : (
          <Booking
            key={cell.key}
            handle={handle}
            cell={cell}
            name={cellName(cell, text)}
            layout={layout}
            locale={locale}
            opens={opens}
            renderBooking={renderBooking}
          />
        ),
      )
    return (
      <SlotRow
        key={layout.slots[row]?.start ?? row}
        handle={handle}
        row={row}
        layout={layout}
        locale={locale}
        cells={cells}
      />
    )
  })
  return usePart(
    handle,
    "grid",
    {},
    {
      "aria-labelledby": headingId,
      style: cssVars({ "--schedule-tracks": Math.max(1, layout.columns.length) * layout.lanes }),
      className:
        "grid grid-cols-[max-content_repeat(var(--schedule-tracks),minmax(0,1fr))] auto-rows-(--control-height) overflow-hidden rounded-surface border border-border bg-card text-card-foreground",
      children: (
        <>
          {layout.columns.length > 0 ? <HeadRow handle={handle} layout={layout} labels={labels} /> : null}
          {rows}
        </>
      ),
    },
  )
}

export { cellName, ScheduleGrid }
export type { DayScheduleHandle, RenderBooking }
