import type { ZoneDay } from "@/components/ui/event-calendar-clock"
import { spansDays, timedWithin, type EventIndex, type IndexedEvent } from "@/components/ui/event-calendar-index"
import {
  daysCovered,
  layoutDayColumn,
  layoutWeekRow,
  type DayBlock,
  type WeekCell,
} from "@/components/ui/event-calendar-lanes"
import { daysPerWeek } from "@/components/ui/event-calendar-period"

type DayColumn = { day: ZoneDay; blocks: readonly DayBlock[]; count: number }
type WeekRow = {
  days: readonly ZoneDay[]
  cells: readonly WeekCell[]
  /** Everything on each day, shown or not, what lasts all day first. */
  entries: readonly (readonly IndexedEvent[])[]
}

const sameItems = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((item, at) => item === b[at])

type Kept<Value> = { inputs: readonly unknown[]; value: Value }

function createKeeper<Value>() {
  let kept = new Map<string, Kept<Value>>()
  let next = new Map<string, Kept<Value>>()
  return {
    keep(key: string, inputs: readonly unknown[], make: () => Value): Value {
      const last = kept.get(key) ?? next.get(key)
      const entry = last && sameItems(last.inputs, inputs) ? last : { inputs, value: make() }
      next.set(key, entry)
      return entry.value
    },
    turn() {
      if (next.size > 0) kept = next
      next = new Map()
    },
  }
}

const isWithinHours = (entry: IndexedEvent) => !spansDays(entry)

/** Lays out the columns of hours, keeping the ones whose events didn't change. */
function createColumnLayout() {
  const keeper = createKeeper<DayColumn>()
  return (days: readonly ZoneDay[], index: EventIndex, maxLanes: number, lists: number): DayColumn[] => {
    keeper.turn()
    return days.map((day) => {
      const entries = timedWithin(index, day.start, day.end).filter(isWithinHours)
      return keeper.keep(String(day.day), [maxLanes, lists, day.start, day.end, ...entries], () => ({
        day,
        blocks: layoutDayColumn(day, entries, maxLanes, lists),
        count: entries.length,
      }))
    })
  }
}

/** The events drawn as bars over some days. */
const barsWithin = ({ allDay, timed }: EventIndex, days: readonly ZoneDay[]) =>
  [...allDay, ...timed.filter(spansDays)].filter((entry) => daysCovered(days, entry) !== null)

/** Lays out a month's weeks, or the all-day row of one week, keeping the ones whose events didn't change. */
function createWeekLayout({ withTimed }: { withTimed: boolean }) {
  const keeper = createKeeper<WeekRow>()
  return (days: readonly ZoneDay[], index: EventIndex, rows: number): WeekRow[] => {
    keeper.turn()
    const bars = barsWithin(index, days)
    const weeks: WeekRow[] = []
    for (let at = 0; at < days.length; at += daysPerWeek) {
      const week = days.slice(at, at + daysPerWeek)
      const spanning = bars.filter((entry) => daysCovered(week, entry) !== null)
      const timed = week.map((day) => (withTimed ? timedWithin(index, day.start, day.end).filter(isWithinHours) : []))
      const inputs = [rows, week.length, week[0]!.start, ...spanning, ...timed.flatMap((list, day) => [day, ...list])]
      weeks.push(
        keeper.keep(String(week[0]!.day), inputs, () => ({
          days: week,
          cells: layoutWeekRow({ days: week, spanning, timed, rows }),
          entries: week.map((day, place) => [
            ...spanning.filter((entry) => daysCovered([day], entry) !== null),
            ...timed[place]!,
          ]),
        })),
      )
    }
    return weeks
  }
}

export { barsWithin, createColumnLayout, createWeekLayout }
export type { DayColumn, WeekRow }
