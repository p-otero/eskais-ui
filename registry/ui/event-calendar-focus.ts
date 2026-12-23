import type { PlainDay } from "@/components/ui/day-schedule-time"
import { dayNumber, plainDay } from "@/components/ui/event-calendar-clock"
import { hasHours, periodOf, slotKey } from "@/components/ui/event-calendar-period"
import { type CalendarContext, CalendarSlot, dayOfKey, eventOfKey } from "@/components/ui/event-calendar-state"
import { isElementOf } from "@/lib/narrow"

const stopSelector = "[data-calendar-stop]"

const stopOf = (el: HTMLElement) => el.dataset.calendarStop ?? ""

/**
 * Where focus goes in the calendar: a day or a slot of the grid, one tab stop, then that day's events, another. A
 * place that isn't rendered yet gets focus once it is, unless focus has gone elsewhere first.
 */
function createCalendarFocus(context: CalendarContext) {
  const { store } = context
  let cellAwaited: string | undefined
  let eventAwaited: string | undefined

  const root = () => context.element("root")
  const isFocusFree = () => {
    const el = root()
    if (!el) return true
    const active = el.ownerDocument.activeElement
    return !active || active === el.ownerDocument.body || el.contains(active)
  }
  const stops = () => [...(root()?.querySelectorAll<HTMLElement>(stopSelector) ?? [])]

  const cellSlot = () => (hasHours(store.get().view) ? "slot" : "day")
  const cellKey = (slot: typeof CalendarSlot.day | typeof CalendarSlot.slot) => {
    const { day, minutes } = store.get()
    return slot === CalendarSlot.slot ? slotKey(day, minutes) : day
  }
  const focusCell = (slot: typeof CalendarSlot.day | typeof CalendarSlot.slot = cellSlot()) => {
    const key = cellKey(slot)
    const el = context.element(slot, key)
    cellAwaited = el ? undefined : key
    el?.focus()
  }

  return {
    focusCell,
    activeCell: () => context.element(cellSlot(), cellKey(cellSlot())),
    bindCell(el: HTMLElement, key: string) {
      if (cellAwaited !== key) return
      cellAwaited = undefined
      if (isFocusFree()) el.focus()
    },
    cellFocused(day: PlainDay, minutes: number | undefined) {
      cellAwaited = undefined
      eventAwaited = undefined
      const state = store.get()
      if (state.day === day && (minutes === undefined || state.minutes === minutes)) return
      store.set({ day, stop: null, ...(minutes === undefined ? {} : { minutes }) })
    },
    /** Follows an event that a key just moved to wherever it's drawn next. */
    awaitEvent(id: string) {
      eventAwaited = id
    },
    bindEvent(el: HTMLElement, key: string) {
      if (eventAwaited !== eventOfKey(key)) return
      if (isFocusFree()) el.focus()
      eventAwaited = undefined
    },
    eventFocused(key: string) {
      const day = plainDay(dayOfKey(key))
      const state = store.get()
      if (state.stop !== key || state.day !== day) store.set({ stop: key, day })
    },
    /** The stop an arrow moves to from an event: along its day, or to the next day that has one. */
    stopAfter(el: HTMLElement, key: string): HTMLElement | undefined {
      const all = stops()
      const day = dayOfKey(stopOf(el))
      const mates = all.filter((stop) => dayOfKey(stopOf(stop)) === day)
      const at = mates.indexOf(el)
      if (key === "ArrowDown") return mates[at + 1]
      if (key === "ArrowUp") return mates[at - 1]
      if (key === "Home") return mates[0]
      if (key === "End") return mates.at(-1)
      const days = [...new Set(all.map((stop) => dayOfKey(stopOf(stop))))].toSorted((a, b) => a - b)
      const next = key === "ArrowRight" ? days.find((other) => other > day) : days.findLast((other) => other < day)
      return next === undefined ? undefined : all.find((stop) => dayOfKey(stopOf(stop)) === next)
    },
    /** The element an event is drawn as on the page, its day's cell when it's behind a "3 more", or the calendar. */
    elementOf(key: string): HTMLElement | undefined {
      const drawn = context.element("event", key) ?? context.element("more", key)
      if (drawn && isElementOf(drawn, "HTMLElement")) return drawn
      const segment = stops().find((stop) => eventOfKey(stopOf(stop)) === eventOfKey(key))
      return segment ?? context.element("day", plainDay(dayOfKey(key))) ?? context.element("grid") ?? root()
    },
    /** The key an event has on the first day it's drawn on in the period. */
    firstDrawnDay(day: number) {
      const { view, date } = store.get()
      const { first } = periodOf(view, date, context.options().model.weekStart)
      return Math.max(first, day)
    },
    inPeriod(day: PlainDay) {
      const { view, date } = store.get()
      const { first, count } = periodOf(view, date, context.options().model.weekStart)
      const number = dayNumber(day)
      return number >= first && number < first + count
    },
  }
}

type CalendarFocus = ReturnType<typeof createCalendarFocus>

export { createCalendarFocus, stopOf }
export type { CalendarFocus }
