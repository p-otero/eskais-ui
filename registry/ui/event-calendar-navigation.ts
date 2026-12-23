import { addMonths } from "@ui-sdk/core/date"

import type { PlainDay } from "@/components/ui/day-schedule-time"
import { dayNumber, plainDay, weekdayOf } from "@/components/ui/event-calendar-clock"
import { daysPerWeek, lastSlot } from "@/components/ui/event-calendar-period"

type SlotPlace = { day: PlainDay; minutes: number }

const addTo = (day: PlainDay, days: number) => plainDay(dayNumber(day) + days)

const steps: Partial<Record<string, readonly [days: number, weeks: number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** The arrow pressed as it reads left to right. */
function readingKey(event: KeyboardEvent, rtl: boolean) {
  if (!rtl) return event.key
  if (event.key === "ArrowLeft") return "ArrowRight"
  return event.key === "ArrowRight" ? "ArrowLeft" : event.key
}

/** The day a key moves to in a month: arrows by day and week, Home and End along the week, Page Up and Down by month. */
function dayAfterKey(key: string, day: PlainDay, weekStart: number): PlainDay | undefined {
  const step = steps[key]
  if (step) return addTo(day, step[0] + step[1] * daysPerWeek)
  const place = (weekdayOf(dayNumber(day)) - weekStart + daysPerWeek) % daysPerWeek
  if (key === "Home") return addTo(day, -place)
  if (key === "End") return addTo(day, daysPerWeek - 1 - place)
  if (key === "PageUp") return addMonths(day, -1)
  return key === "PageDown" ? addMonths(day, 1) : undefined
}

type SlotGrid = { weekStart: number; slotMinutes: number; days: number }

/**
 * The slot a key moves to among a week's or a day's hours: arrows by slot and day, Home and End along the days, with
 * Ctrl to the first and last slot, Page Up and Down by period.
 */
function slotAfterKey(key: string, withCtrl: boolean, from: SlotPlace, grid: SlotGrid): SlotPlace | undefined {
  const { day, minutes } = from
  const { slotMinutes, days, weekStart } = grid
  const step = steps[key]
  if (step && step[0] !== 0) return { day: addTo(day, step[0]), minutes }
  if (step) {
    const next = minutes + step[1] * slotMinutes
    return { day, minutes: Math.min(lastSlot(slotMinutes), Math.max(0, next)) }
  }
  if (withCtrl && key === "Home") return { day, minutes: 0 }
  if (withCtrl && key === "End") return { day, minutes: lastSlot(slotMinutes) }
  if (key === "PageUp") return { day: addTo(day, -days), minutes }
  if (key === "PageDown") return { day: addTo(day, days), minutes }
  if (days === 1) return undefined
  const edge = key === "Home" || key === "End" ? dayAfterKey(key, day, weekStart) : undefined
  return edge === undefined ? undefined : { day: edge, minutes }
}

export { dayAfterKey, readingKey, slotAfterKey }
export type { SlotPlace }
