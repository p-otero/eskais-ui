import { addMonths, startOfMonth, startOfWeek, daysInMonth } from "@ui-sdk/core/date"

import { parseTime, timeText, type PlainDay } from "@/components/ui/day-schedule-time"
import { dayNumber, minutesPerDay, plainDay } from "@/components/ui/event-calendar-clock"

/** How much the calendar shows at once, and how: a month of days, a week or a day of hours, or a month as a list. */
const CalendarView = { month: "month", week: "week", day: "day", list: "list" } as const
type CalendarView = (typeof CalendarView)[keyof typeof CalendarView]

const calendarViews: readonly CalendarView[] = Object.values(CalendarView)

/** The days a view shows, by number. A month's grid starts and ends on whole weeks; `from` and `to` are its own days. */
type CalendarPeriod = { view: CalendarView; first: number; count: number; from: number; to: number }

const daysPerWeek = 7

const hasHours = (view: CalendarView) => view === CalendarView.week || view === CalendarView.day

function periodOf(view: CalendarView, date: PlainDay, weekStart: number): CalendarPeriod {
  if (view === CalendarView.day) {
    const day = dayNumber(date)
    return { view, first: day, count: 1, from: day, to: day }
  }
  if (view === CalendarView.week) {
    const first = dayNumber(startOfWeek(date, weekStart))
    return { view, first, count: daysPerWeek, from: first, to: first + daysPerWeek - 1 }
  }
  const month = startOfMonth(date)
  const from = dayNumber(month)
  const to = from + daysInMonth(Number(date.slice(0, 4)), Number(date.slice(5, 7))) - 1
  if (view === CalendarView.list) return { view, first: from, count: to - from + 1, from, to }
  const first = dayNumber(startOfWeek(month, weekStart))
  return { view, first, count: Math.ceil((to - first + 1) / daysPerWeek) * daysPerWeek, from, to }
}

/** The same place one period later, or earlier with `-1`. */
function stepDate(view: CalendarView, date: PlainDay, by: number): PlainDay {
  if (view === CalendarView.month || view === CalendarView.list) return addMonths(date, by)
  return plainDay(dayNumber(date) + by * (view === CalendarView.week ? daysPerWeek : 1))
}

const isWithin = ({ first, count }: CalendarPeriod, day: number) => day >= first && day < first + count

/** A slot's key: its day and wall time, like `2026-12-16T09:30`. */
const slotKey = (day: PlainDay, minutes: number) => `${day}T${timeText(minutes)}`

function slotOf(key: string): { day: PlainDay; minutes: number } {
  return { day: key.slice(0, 10), minutes: parseTime(key.slice(11)) ?? 0 }
}

const lastSlot = (slotMinutes: number) => minutesPerDay - slotMinutes

export { CalendarView, calendarViews, daysPerWeek, hasHours, isWithin, lastSlot, periodOf, slotKey, slotOf, stepDate }
export type { CalendarPeriod }
