import { zonedTime, type PlainDay } from "@/components/ui/day-schedule-time"

const minuteMs = 60_000
const minutesPerDay = 1440
const dayMs = minutesPerDay * minuteMs
const probeDays = 7

/** A change of the clock inside a day: from the instant `at`, its wall time runs `minutes` further on, or back. */
type ClockShift = { at: number; minutes: number }

/** A calendar day on a zone's clock. Days are numbered from 1970-01-01, so they add and compare as numbers. */
type ZoneDay = {
  day: number
  /** The instants it starts and ends at, in ms: 23, 24 or 25 hours apart, or with half hours at Lord Howe. */
  start: number
  end: number
  /** The wall time it starts at: 0 except where a clock change skips midnight. */
  first: number
  shift: ClockShift | null
}

type ZoneClock = {
  timeZone: string | undefined
  /** Minutes the zone is ahead of UTC at an instant. */
  offsetAt: (instant: number) => number
  /** The day an instant falls on. */
  dayOf: (instant: number) => number
  /** `count` days from `first`. Perf: a range without a clock change asks `Intl` once a week, not once a day. */
  days: (first: number, count: number) => ZoneDay[]
  /** The instant of `minutes` past midnight; one a clock change skips moves on by what was skipped. */
  instantAt: (day: number, minutes: number) => number
}

const dayNumber = (day: PlainDay) => Math.round(Date.parse(day) / dayMs)
const plainDay = (day: number): PlainDay => new Date(day * dayMs).toISOString().slice(0, 10)
const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7

/** Minutes past midnight a clock on the wall shows at an instant of `day`. */
function wallMinutes({ start, first, shift }: ZoneDay, instant: number) {
  const elapsed = (instant - start) / minuteMs
  return first + elapsed + (shift && instant >= shift.at ? shift.minutes : 0)
}

/** The instant a wall shows `minutes` at: the first of two when the clock goes back over it. */
function instantOn({ start, first, shift }: ZoneDay, minutes: number) {
  const before = start + (minutes - first) * minuteMs
  if (!shift || before < shift.at) return Math.max(start, before)
  const after = before - shift.minutes * minuteMs
  return after >= shift.at ? after : before
}

function offsetReader(timeZone: string | undefined) {
  if (timeZone === undefined) return (instant: number) => -new Date(instant).getTimezoneOffset()
  return (instant: number) => {
    const { day, minutes } = zonedTime(instant, timeZone)
    return Math.round((dayNumber(day) * dayMs + minutes * minuteMs - instant) / minuteMs)
  }
}

function createZoneClock(timeZone?: string): ZoneClock {
  const offsetAt = offsetReader(timeZone)

  const startOf = (day: number) => {
    const midnight = day * dayMs
    const [before, after] = [offsetAt(midnight - dayMs), offsetAt(midnight + dayMs)]
    if (before === after) return midnight - before * minuteMs
    const candidates = [before, after].map((offset) => ({ offset, at: midnight - offset * minuteMs }))
    const valid = candidates.filter(({ at, offset }) => offsetAt(at) === offset).map(({ at }) => at)
    return valid.length > 0 ? Math.min(...valid) : midnight - before * minuteMs
  }

  const shiftIn = (start: number, end: number): ClockShift | null => {
    const from = offsetAt(start)
    const to = offsetAt(end - minuteMs)
    if (from === to) return null
    let [low, high] = [0, Math.round((end - start) / minuteMs) - 1]
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2)
      if (offsetAt(start + middle * minuteMs) === from) low = middle
      else high = middle
    }
    return { at: start + high * minuteMs, minutes: to - from }
  }

  const steadyOffset = (first: number, count: number) => {
    const offset = offsetAt((first - 1) * dayMs)
    for (let day = first - 1 + probeDays; day < first + count + 1; day += probeDays) {
      if (offsetAt(day * dayMs) !== offset) return undefined
    }
    return offsetAt((first + count + 1) * dayMs) === offset ? offset : undefined
  }

  const dayFrom = (day: number, start: number, end: number): ZoneDay => ({
    day,
    start,
    end,
    first: Math.round((start - day * dayMs) / minuteMs) + offsetAt(start),
    shift: shiftIn(start, end),
  })

  const days = (first: number, count: number) => {
    const offset = steadyOffset(first, count)
    if (offset !== undefined) {
      return Array.from({ length: count }, (_, index): ZoneDay => {
        const start = (first + index) * dayMs - offset * minuteMs
        return { day: first + index, start, end: start + dayMs, first: 0, shift: null }
      })
    }
    const starts = Array.from({ length: count + 1 }, (_, index) => startOf(first + index))
    return starts.slice(0, count).map((start, index) => dayFrom(first + index, start, starts[index + 1]!))
  }

  return {
    timeZone,
    offsetAt,
    dayOf: (instant) => Math.floor((instant + offsetAt(instant) * minuteMs) / dayMs),
    days,
    instantAt: (day, minutes) => {
      const whole = day + Math.floor(minutes / minutesPerDay)
      return instantOn(days(whole, 1)[0]!, minutes - (whole - day) * minutesPerDay)
    },
  }
}

const clocks = new Map<string, ZoneClock>()

/** The clock of a zone (the runtime's without one), kept for the next call. */
function clockOf(timeZone?: string): ZoneClock {
  const key = timeZone ?? ""
  let clock = clocks.get(key)
  if (!clock) {
    clock = createZoneClock(timeZone)
    clocks.set(key, clock)
  }
  return clock
}

export { clockOf, dayMs, dayNumber, instantOn, minuteMs, minutesPerDay, plainDay, wallMinutes, weekdayOf }
export type { ClockShift, ZoneClock, ZoneDay }
