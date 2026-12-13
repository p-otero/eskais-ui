import {
  createChange,
  createRovingFocus,
  definePrimitive,
  dispatch,
  selects,
  type ChangeDetails,
  type RovingFocusMoveContext,
} from "@ui-sdk/core"

import { settled, unavailable, type ActionCall } from "@/lib/action-refusal"
import { stringOf } from "@/lib/narrow"
import {
  CellKind,
  Step,
  stepCell,
  type BookingCell,
  type DayScheduleBooking,
  type DayScheduleSlot,
  type FreeCell,
  type ScheduleCell,
  type ScheduleLayout,
} from "@/components/ui/day-schedule-layout"
import { addDays, isPlainDay, parseTime, timeText, type PlainDay } from "@/components/ui/day-schedule-time"

/** Why the selected slot changed: a press on it, or a call (an agent's step, app code). */
const DayScheduleValueReason = { itemPress: "item-press", imperative: "imperative" } as const
type DayScheduleValueReason = (typeof DayScheduleValueReason)[keyof typeof DayScheduleValueReason]

/** Why the day changed: the previous or next day, or a call that names one. */
const DayScheduleDayReason = { previous: "previous-day", next: "next-day", imperative: "imperative" } as const
type DayScheduleDayReason = (typeof DayScheduleDayReason)[keyof typeof DayScheduleDayReason]

type DayScheduleOptions = {
  day: PlainDay
  /** Without it, the schedule shows one fixed day: `previousDay`, `nextDay` and `goToDay` aren't available. */
  onDayChange?: (day: PlainDay, details: ChangeDetails<DayScheduleDayReason>) => void
  /** The selected free slot's key (`"09:30"`, or `"09:30 room-a"` with columns). */
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (key: string | null, details: ChangeDetails<DayScheduleValueReason>) => void
  layout: ScheduleLayout
  /** Each cell's name, as people and agents read it. */
  cellLabel: (cell: ScheduleCell) => string
  /** A press on a free slot, after it's selected, or an agent's `book`. */
  onCreate?: (slot: DayScheduleSlot, details: { event?: Event | undefined }) => void
  /** A press on a booking, or an agent's `openBooking`. */
  onOpen?: (booking: DayScheduleBooking, details: { event?: Event | undefined }) => void
}

type CellProps = { value: string; kind: string; disabled: boolean; rows: number }

const freePrefix = "free:"
const slotKeyOf = (cellKey: string) => (cellKey.startsWith(freePrefix) ? cellKey.slice(freePrefix.length) : null)

const fold = (text: string) => text.trim().toLocaleLowerCase()

function stepOf(event: KeyboardEvent, rtl: boolean): Step | "first" | "last" | undefined {
  if (event.altKey || event.shiftKey) return undefined
  const mod = event.ctrlKey || event.metaKey
  if (event.key === "Home") return mod ? "first" : Step.rowStart
  if (event.key === "End") return mod ? "last" : Step.rowEnd
  if (mod) return undefined
  switch (event.key) {
    case "ArrowDown":
      return Step.down
    case "ArrowUp":
      return Step.up
    case "ArrowRight":
      return rtl ? Step.left : Step.right
    case "ArrowLeft":
      return rtl ? Step.right : Step.left
    default:
      return undefined
  }
}

/**
 * A day as an APG grid of time slots by column, one tab stop: arrows move by slot and column (Left and Right follow
 * the text direction), Home and End to a row's ends, Ctrl/⌘ with them to the first and last cell. Enter, Space or a
 * press on a free slot selects it and asks to create a booking there; on a booking, it opens it.
 */
const daySchedule = definePrimitive({
  name: "day-schedule",
  options: {
    day: "string",
    onDayChange: "callback",
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    layout: "value",
    cellLabel: "callback",
    onCreate: "callback",
    onOpen: "callback",
  },
  state: (options: DayScheduleOptions) => ({
    active: null as string | null,
    value: options.value !== undefined ? options.value : (options.defaultValue ?? null),
    day: options.day,
  }),
  sync: (options) => ({ day: options.day, ...(options.value === undefined ? {} : { value: options.value }) }),
  controlled: ["value"],
  api: (context) => {
    const change = createChange(context)
    const layout = () => context.options().layout
    const cellOf = (key: string) => layout().cells.find((cell) => cell.key === key)

    const move = (event: KeyboardEvent, { from, rtl }: RovingFocusMoveContext) => {
      const step = stepOf(event, rtl)
      const cell = cellOf(from.key)
      if (step === undefined || !cell) return undefined
      const { cells } = layout()
      if (step === "first") return cells[0]?.key
      if (step === "last") return cells.at(-1)?.key
      return stepCell(layout(), cell, step).key
    }
    const roving = createRovingFocus(context, {
      slot: "cell",
      key: "active",
      move,
      preferred: (item) => slotKeyOf(item.key) === context.store.get().value,
      claims: (state, item) => state.value === null || slotKeyOf(item.key) === state.value,
    })

    const columnList = () =>
      layout()
        .columns.map((column) => column.label)
        .join(", ")

    const resolveSlot = (action: string, time: unknown, column: unknown): FreeCell => {
      let timeArg = time
      let columnArg = column
      if (typeof time === "string" && column === undefined && time.trim().includes(" ")) {
        const at = time.trim().indexOf(" ")
        timeArg = time.trim().slice(0, at)
        columnArg = time.trim().slice(at + 1)
      }
      const minutes =
        typeof timeArg === "number" ? timeArg : typeof timeArg === "string" ? parseTime(timeArg) : undefined
      if (minutes === undefined) throw new RangeError(`"${stringOf(time)}" isn't a time like 09:30.`)
      const { columns, slots } = layout()
      let index = 0
      if (columns.length > 0) {
        if (columnArg === undefined) {
          if (columns.length > 1) throw new RangeError(`Name a column for ${timeText(minutes)}: ${columnList()}.`)
        } else {
          const wanted = fold(stringOf(columnArg))
          index = columns.findIndex((entry) => fold(entry.id) === wanted || fold(entry.label) === wanted)
          if (index === -1) throw new RangeError(`No column "${stringOf(columnArg)}". Columns: ${columnList()}.`)
        }
      }
      const first = slots[0]
      const last = slots.at(-1)
      if (!first || !last || minutes < first.start || minutes >= last.end) {
        throw new RangeError(
          `No slot at ${timeText(minutes)}: the schedule shows ${timeText(first?.start ?? 0)} to ${timeText(last?.end ?? 0)}.`,
        )
      }
      const row = slots.findIndex((slot) => minutes >= slot.start && minutes < slot.end)
      const cell = layout().cells.find(
        (entry) => entry.column === index && entry.row <= row && row < entry.row + entry.rows,
      )
      const where = columns.length > 0 ? ` in ${columns[index]?.label ?? ""}` : ""
      if (cell?.kind === CellKind.booking) {
        return unavailable(action, `isn't available at ${timeText(minutes)}${where}: "${cell.booking.title}" is there`)
      }
      if (!cell) return unavailable(action, `isn't available at ${timeText(minutes)}${where}`)
      if (cell.disabled)
        return unavailable(action, `isn't available at ${timeText(minutes)}${where}: it can't be booked`)
      return cell
    }

    const select = (action: string, cell: FreeCell, call: ActionCall & { reason: DayScheduleValueReason }) => {
      if (context.store.get().value === cell.slot.key) return true
      return settled(change("value", cell.slot.key, call), action, call)
    }

    const create = (action: string, cell: FreeCell, call: ActionCall & { reason: DayScheduleValueReason }) => {
      const onCreate = context.options().onCreate
      if (!select(action, cell, call)) return false
      onCreate?.(cell.slot, { event: call.event })
      return true
    }

    const open = (cell: BookingCell, event?: Event) => {
      context.options().onOpen?.(cell.booking, { event })
      return true
    }

    const press = (key: string, event?: Event) => {
      const cell = cellOf(key)
      if (!cell) return false
      if (cell.kind === CellKind.booking) {
        if (!context.options().onOpen) return unavailable("openBooking", "isn't available here", { event })
        return open(cell, event)
      }
      if (cell.disabled) return unavailable("selectSlot", "isn't available: the slot can't be booked", { event })
      return create("selectSlot", cell, { reason: DayScheduleValueReason.itemPress, event })
    }

    const moveDay = (action: string, day: PlainDay, reason: DayScheduleDayReason, event?: Event) => {
      if (!context.options().onDayChange) {
        return unavailable(action, "isn't available: this schedule shows one day", { event })
      }
      if (day === context.store.get().day) return true
      return settled(!dispatch(context, "onDayChange", day, { reason, event }), action, { event })
    }

    return {
      roving,
      press,
      keydown(event: KeyboardEvent, el: HTMLElement, key: string) {
        if (event.defaultPrevented || event.target !== el) return
        if (roving.keydown(event, el)) {
          event.preventDefault()
          return
        }
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault()
          press(key, event)
        }
      },
      /** Selects the free slot at `time` (`"09:30"`) in `column` (its id or label), or `"09:30 Room A"` alone. */
      selectSlot(time: unknown, column?: unknown) {
        const call = { reason: DayScheduleValueReason.imperative }
        return select("selectSlot", resolveSlot("selectSlot", time, column), call)
      },
      /** Asks the app to create a booking at a free slot, or at the selected one without arguments. */
      book(time?: unknown, column?: unknown) {
        if (!context.options().onCreate) {
          return unavailable("book", "isn't available: this schedule doesn't create bookings")
        }
        const call = { reason: DayScheduleValueReason.imperative }
        if (time !== undefined) return create("book", resolveSlot("book", time, column), call)
        const selected = context.store.get().value
        if (selected === null) {
          return unavailable("book", "needs a slot: pass its time, like 09:30, or select one first")
        }
        const cell = cellOf(`${freePrefix}${selected}`)
        if (cell?.kind !== CellKind.free || cell.disabled) {
          return unavailable("book", `isn't available at ${selected}: the slot isn't free`)
        }
        return create("book", cell, call)
      },
      /** Opens a booking by its id or its title. */
      openBooking(booking: unknown) {
        if (!context.options().onOpen) return unavailable("openBooking", "isn't available here")
        const bookings = layout().cells.filter((cell) => cell.kind === CellKind.booking)
        const wanted = stringOf(booking)
        const byId = bookings.find((cell) => cell.booking.id === wanted)
        const byTitle = bookings.filter((cell) => fold(cell.booking.title) === fold(wanted))
        const found = byId ?? (byTitle.length === 1 ? byTitle[0] : undefined)
        if (!found) {
          const known = bookings.map((cell) => `${cell.booking.title} (${cell.booking.id})`).join(", ")
          throw new RangeError(
            byTitle.length > 1
              ? `"${wanted}" names ${String(byTitle.length)} bookings; pass its id: ${known}.`
              : `No booking "${wanted}" on ${layout().day}. Bookings: ${known || "none"}.`,
          )
        }
        return open(found)
      },
      previousDay(event?: Event) {
        return moveDay("previousDay", addDays(context.store.get().day, -1), DayScheduleDayReason.previous, event)
      },
      nextDay(event?: Event) {
        return moveDay("nextDay", addDays(context.store.get().day, 1), DayScheduleDayReason.next, event)
      },
      /** Shows another day, like `2026-12-24`. */
      goToDay(day: unknown) {
        if (!isPlainDay(day)) throw new RangeError(`"${stringOf(day)}" isn't a day like 2026-12-10.`)
        return moveDay("goToDay", day, DayScheduleDayReason.imperative)
      },
      items: () =>
        layout().cells.map((cell) => ({
          value: cell.kind === CellKind.free ? cell.slot.key : cell.booking.id,
          label: context.options().cellLabel(cell),
        })),
    }
  },
  slots: (slot) => ({
    root: slot({ role: "group" }),
    grid: slot({ role: "grid", keys: { none: "its cells move focus" } }),
    row: slot<{ value: string }>({ props: { value: "string" }, role: "row" }),
    columnHeader: slot<{ value: string }>({ props: { value: "string" }, role: "columnheader" }),
    rowHeader: slot<{ value: string }>({ props: { value: "string" }, role: "rowheader" }),
    cell: slot<CellProps>({
      props: { value: "string", kind: "string", disabled: "boolean", rows: "number" },
      role: "gridcell",
      focus: "roving",
      keys: ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "mod+Home", "mod+End", "Enter", " "],
      // Perf: a move re-renders only the cell losing the stop and the one taking it.
      selects: selects({ active: ({ key }) => [key, null] }),
      attrs: (state, part) => {
        const slotKey = slotKeyOf(part.key)
        const selected = slotKey !== null && state.value === slotKey
        return {
          tabindex: part.api.roving.tabIndex(state, part),
          "aria-selected": part.props.kind === CellKind.free ? String(selected) : undefined,
          "aria-disabled": part.props.disabled ? "true" : undefined,
          "aria-rowspan": part.props.rows > 1 ? String(part.props.rows) : undefined,
          "data-kind": part.props.kind,
          "data-selected": selected ? "" : undefined,
          "data-disabled": part.props.disabled ? "" : undefined,
          "data-active": state.active === part.key ? "" : undefined,
        }
      },
      press: ({ key, api }, event) => {
        api.press(key, event)
      },
      on: {
        keydown: (event, { el, api, key }) => {
          if (el) api.keydown(event, el, key)
        },
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
  }),
  agent: {
    actions: ["selectSlot", "book", "openBooking", "previousDay", "nextDay", "goToDay"],
    items: (api) => api.items(),
  },
})

export { daySchedule, DayScheduleDayReason, DayScheduleValueReason }
export type { DayScheduleOptions }
