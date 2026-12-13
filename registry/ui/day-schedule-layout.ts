import type { Tone } from "@/lib/tone"
import {
  minutesPerDay,
  overlaps,
  slotTimes,
  spanOnDay,
  timeText,
  type MinuteSpan,
  type PlainDay,
  type TimeOfDay,
} from "@/components/ui/day-schedule-time"

/** A room, a person or another resource the day is split by. */
type DayScheduleColumn = { id: string; label: string }

type DayScheduleBooking = {
  id: string
  title: string
  start: TimeOfDay
  end: TimeOfDay
  /** The column's `id`; the first column without it. */
  column?: string
  tone?: Tone
}

/** A free slot: what `onCreate` gets, and what `value` names by its `key`. */
type DayScheduleSlot = {
  /** `"09:30"`, or `"09:30 room-a"` with columns: the slot's `value`. */
  key: string
  day: PlainDay
  start: number
  end: number
  /** The column's `id`, `undefined` without columns. */
  column: string | undefined
}

const CellKind = { free: "free", booking: "booking" } as const
type CellKind = (typeof CellKind)[keyof typeof CellKind]

type CellPlace = {
  /** The cell's key in the grid. */
  key: string
  /** The column's index. */
  column: number
  /** The first lane, and how many lanes it spans. */
  lane: number
  lanes: number
  /** The first slot row, and how many rows it spans. */
  row: number
  rows: number
}

type FreeCell = CellPlace & { kind: typeof CellKind.free; slot: DayScheduleSlot; disabled: boolean }

type BookingCell = CellPlace & {
  kind: typeof CellKind.booking
  booking: DayScheduleBooking
  /** The minutes it takes within the day's range. */
  span: MinuteSpan
  /** How far from its rows' top and bottom edges it starts and ends, as fractions of their height. */
  inset: { top: number; bottom: number }
}

type ScheduleCell = FreeCell | BookingCell

type ScheduleLayout = {
  day: PlainDay
  /** Each row's span. */
  slots: readonly MinuteSpan[]
  columns: readonly DayScheduleColumn[]
  /** The lanes every column is split into, so overlapping bookings sit side by side. */
  lanes: number
  /** In reading order: by row, then column, then lane. */
  cells: readonly ScheduleCell[]
  /** Bookings left out: outside the hours shown, on another day, with an unknown column or unreadable times. */
  hidden: readonly DayScheduleBooking[]
}

type LayoutInput = {
  day: PlainDay
  startHour: number
  endHour: number
  slotMinutes: number
  columns?: readonly DayScheduleColumn[] | undefined
  bookings?: readonly DayScheduleBooking[] | undefined
  timeZone?: string | undefined
  /** A free slot no one may take, like one in the past. */
  isSlotDisabled?: ((slot: DayScheduleSlot) => boolean) | undefined
}

const noColumn: DayScheduleColumn = { id: "", label: "" }

const slotKey = (start: number, column: string | undefined) =>
  column === undefined ? timeText(start) : `${timeText(start)} ${column}`

const freeKey = (key: string) => `free:${key}`
const bookingKey = (id: string) => `booking:${id}`

type Placed = { booking: DayScheduleBooking; span: MinuteSpan; row: number; rows: number; lane: number; lanes: number }

function placeLanes(placed: Placed[]) {
  placed.sort((a, b) => a.row - b.row || b.rows - a.rows)
  const laneEnds: number[] = []
  for (const item of placed) {
    let lane = laneEnds.findIndex((end) => end <= item.row)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = item.row + item.rows
    item.lane = lane
  }
  return laneEnds.length
}

const rowsOverlap = (a: Placed, b: Placed) => a.row < b.row + b.rows && b.row < a.row + a.rows

function widen(placed: readonly Placed[], lanes: number) {
  for (const item of placed) {
    let span = 1
    while (
      item.lane + span < lanes &&
      !placed.some((other) => other.lane === item.lane + span && rowsOverlap(item, other))
    )
      span += 1
    item.lanes = span
  }
}

/** Where every slot and booking of a day goes in the schedule's grid. */
function layoutDay({
  day,
  startHour,
  endHour,
  slotMinutes,
  columns: columnsInput,
  bookings = [],
  timeZone,
  isSlotDisabled,
}: LayoutInput): ScheduleLayout {
  const rangeStart = Math.max(0, Math.round(startHour * 60))
  const rangeEnd = Math.min(minutesPerDay, Math.round(endHour * 60))
  if (rangeEnd <= rangeStart) throw new RangeError(`endHour (${String(endHour)}) must come after startHour.`)
  const slots = slotTimes(rangeStart, rangeEnd, slotMinutes).map((start) => ({
    start,
    end: Math.min(rangeEnd, start + slotMinutes),
  }))
  const hasColumns = columnsInput !== undefined && columnsInput.length > 0
  const columns = hasColumns ? columnsInput : [noColumn]
  const range = { start: rangeStart, end: rangeEnd }
  const hidden: DayScheduleBooking[] = []
  const byColumn = columns.map((): Placed[] => [])

  for (const booking of bookings) {
    const index = booking.column === undefined ? 0 : columns.findIndex((column) => column.id === booking.column)
    const span = spanOnDay(day, booking.start, booking.end, timeZone)
    if (index === -1 || span === null || !overlaps(span, range)) {
      hidden.push(booking)
      continue
    }
    const shown = { start: Math.max(span.start, rangeStart), end: Math.min(span.end, rangeEnd) }
    const row = Math.floor((shown.start - rangeStart) / slotMinutes)
    const last = Math.ceil((shown.end - rangeStart) / slotMinutes)
    byColumn[index]?.push({ booking, span: shown, row, rows: Math.max(1, last - row), lane: 0, lanes: 1 })
  }

  const lanes = Math.max(1, ...byColumn.map(placeLanes))
  const cells: ScheduleCell[] = []
  byColumn.forEach((placed, column) => {
    widen(placed, lanes)
    const covered = new Set<number>()
    for (const item of placed) {
      for (let row = item.row; row < item.row + item.rows; row += 1) covered.add(row)
      const top = slots[item.row]?.start ?? rangeStart
      const bottom = slots[item.row + item.rows - 1]?.end ?? rangeEnd
      const height = bottom - top
      cells.push({
        kind: CellKind.booking,
        key: bookingKey(item.booking.id),
        column,
        lane: item.lane,
        lanes: item.lanes,
        row: item.row,
        rows: item.rows,
        booking: item.booking,
        span: item.span,
        inset: { top: (item.span.start - top) / height, bottom: (bottom - item.span.end) / height },
      })
    }
    const columnId = hasColumns ? columns[column]?.id : undefined
    slots.forEach((span, row) => {
      if (covered.has(row)) return
      const key = slotKey(span.start, columnId)
      const slot = { key, day, start: span.start, end: span.end, column: columnId }
      cells.push({
        kind: CellKind.free,
        key: freeKey(key),
        column,
        lane: 0,
        lanes,
        row,
        rows: 1,
        slot,
        disabled: isSlotDisabled?.(slot) ?? false,
      })
    })
  })
  cells.sort((a, b) => a.row - b.row || a.column - b.column || a.lane - b.lane)
  return { day, slots, columns: hasColumns ? columns : [], lanes, cells, hidden }
}

const Step = { up: "up", down: "down", left: "left", right: "right", rowStart: "rowStart", rowEnd: "rowEnd" } as const
type Step = (typeof Step)[keyof typeof Step]

const x = (cell: CellPlace, lanes: number) => cell.column * lanes + cell.lane
const coversRow = (cell: CellPlace, row: number) => cell.row <= row && row < cell.row + cell.rows
const sharesLanes = (a: CellPlace, b: CellPlace) => a.lane < b.lane + b.lanes && b.lane < a.lane + a.lanes

/** The cell a step from `from` lands on, in visual order (left is the line's start), or `from` at an edge. */
function stepCell(layout: Pick<ScheduleLayout, "cells" | "lanes">, from: CellPlace, step: Step): CellPlace {
  const { cells, lanes } = layout
  const column = cells.filter((cell) => cell.column === from.column)
  const closest = (candidates: CellPlace[], distance: (cell: CellPlace) => number) =>
    candidates.toSorted(
      (a, b) =>
        distance(a) - distance(b) ||
        Number(sharesLanes(b, from)) - Number(sharesLanes(a, from)) ||
        Math.abs(a.lane - from.lane) - Math.abs(b.lane - from.lane),
    )[0] ?? from
  switch (step) {
    case Step.down:
      return closest(
        column.filter((cell) => cell.row >= from.row + from.rows),
        (cell) => cell.row,
      )
    case Step.up:
      return closest(
        column.filter((cell) => cell.row + cell.rows <= from.row),
        (cell) => -(cell.row + cell.rows),
      )
    default: {
      const line = cells.filter((cell) => coversRow(cell, from.row)).toSorted((a, b) => x(a, lanes) - x(b, lanes))
      const at = line.findIndex((cell) => cell.key === from.key)
      if (step === Step.rowStart) return line[0] ?? from
      if (step === Step.rowEnd) return line.at(-1) ?? from
      return line[at + (step === Step.right ? 1 : -1)] ?? from
    }
  }
}

export { CellKind, layoutDay, slotKey, Step, stepCell }
export type {
  BookingCell,
  CellPlace,
  DayScheduleBooking,
  DayScheduleColumn,
  DayScheduleSlot,
  FreeCell,
  ScheduleCell,
  ScheduleLayout,
}
