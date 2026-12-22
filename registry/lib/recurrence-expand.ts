import {
  civilOf,
  dayOfCivil,
  isLeapYear,
  minutesPerDay,
  monthLength,
  wallZone,
  weekdayOf,
  type WallZone,
} from "@/lib/recurrence-days"
import {
  RecurrenceFrequency,
  RecurrenceUnit,
  RuleTimeKind,
  type RecurrenceRule,
  type RecurrenceSet,
  type RuleTime,
} from "@/lib/recurrence-rule"

/** Which dates to read: wall times from `from` (included) to `to` (left out), at most `limit` of them. */
type OccurrenceWindow = {
  from?: number | undefined
  to?: number | undefined
  limit?: number | undefined
  /** The zone the series' wall times are on, for times written in UTC or another zone; the runtime's by default. */
  zone?: WallZone | undefined
}

type DayFacts = {
  day: number
  year: number
  month: number
  date: number
  monthDays: number
  yearDay: number
  yearDays: number
  weekday: number
}

const monday = 1
const gregorianYears = 400

// Spec: Periods in the 400 years after which the Gregorian calendar repeats: a rule that finds nothing in them never will.
const barrenPeriods = {
  [RecurrenceFrequency.daily]: 146_097,
  [RecurrenceFrequency.weekly]: 20_872,
  [RecurrenceFrequency.monthly]: gregorianYears * 12,
  [RecurrenceFrequency.yearly]: gregorianYears,
}

function factsOf(day: number): DayFacts {
  const { year, month, date } = civilOf(day)
  const yearStart = dayOfCivil(year, 1, 1)
  return {
    day,
    year,
    month,
    date,
    monthDays: monthLength(year, month),
    yearDay: day - yearStart + 1,
    yearDays: isLeapYear(year) ? 366 : 365,
    weekday: weekdayOf(day),
  }
}

function monthFacts(year: number, month: number, into: DayFacts[]) {
  const first = dayOfCivil(year, month, 1)
  const [monthDays, yearDays] = [monthLength(year, month), isLeapYear(year) ? 366 : 365]
  const yearStart = dayOfCivil(year, 1, 1)
  for (let date = 1; date <= monthDays; date += 1) {
    const day = first + date - 1
    into.push({ day, year, month, date, monthDays, yearDay: day - yearStart + 1, yearDays, weekday: weekdayOf(day) })
  }
}

// Spec: The first day of week 1: the first week, from `weekStart`, with at least four days in the year.
function firstWeekOf(year: number, weekStart: number) {
  const newYear = dayOfCivil(year, 1, 1)
  const start = newYear - ((weekdayOf(newYear) - weekStart + 7) % 7)
  return newYear - start >= 4 ? start + 7 : start
}

function weekNumberOf(day: number, year: number, weekStart: number) {
  const [first, next] = [firstWeekOf(year, weekStart), firstWeekOf(year + 1, weekStart)]
  if (day >= next) return { number: 1, weeks: (firstWeekOf(year + 2, weekStart) - next) / 7 }
  if (day < first) {
    const previous = firstWeekOf(year - 1, weekStart)
    return { number: Math.floor((day - previous) / 7) + 1, weeks: (first - previous) / 7 }
  }
  return { number: Math.floor((day - first) / 7) + 1, weeks: (next - first) / 7 }
}

const inList = (list: readonly number[], value: number, size: number) =>
  list.includes(value) || list.includes(value - size - 1)

// Spec: The rule with RFC 5545's defaults from its first date filled in, and how each part tests a day.
function compile(rule: RecurrenceRule, startDay: number) {
  const start = civilOf(startDay)
  const { frequency } = rule
  const plain = !rule.byWeekNo && !rule.byYearDay && !rule.byMonthDay && !rule.byDay
  const byMonthDay =
    rule.byMonthDay ??
    (plain && (frequency === RecurrenceFrequency.monthly || frequency === RecurrenceFrequency.yearly)
      ? [start.date]
      : undefined)
  const byMonth = rule.byMonth ?? (plain && frequency === RecurrenceFrequency.yearly ? [start.month] : undefined)
  const byDay =
    rule.byDay ?? (plain && frequency === RecurrenceFrequency.weekly ? [{ weekday: weekdayOf(startDay) }] : undefined)
  const weekStart = rule.weekStart ?? monday
  const nthInMonth =
    frequency === RecurrenceFrequency.monthly ||
    (frequency === RecurrenceFrequency.yearly && rule.byMonth !== undefined)
  const counts = frequency === RecurrenceFrequency.monthly || frequency === RecurrenceFrequency.yearly
  const nthOf = rule.byWeekNo
    ? undefined
    : counts
      ? nthInMonth
        ? RecurrenceUnit.month
        : RecurrenceUnit.year
      : undefined

  const dayMatches = (facts: DayFacts) =>
    byDay!.some(({ weekday, nth }) => {
      if (weekday !== facts.weekday) return false
      if (nth === undefined || nthOf === undefined) return true
      const [at, size] =
        nthOf === RecurrenceUnit.month ? [facts.date, facts.monthDays] : [facts.yearDay, facts.yearDays]
      return nth > 0 ? Math.floor((at - 1) / 7) + 1 === nth : -(Math.floor((size - at) / 7) + 1) === nth
    })

  return (facts: DayFacts) => {
    if (byMonth && !byMonth.includes(facts.month)) return false
    if (rule.byWeekNo && frequency === RecurrenceFrequency.yearly) {
      const { number, weeks } = weekNumberOf(facts.day, facts.year, weekStart)
      if (!inList(rule.byWeekNo, number, weeks)) return false
    }
    if (rule.byYearDay && !inList(rule.byYearDay, facts.yearDay, facts.yearDays)) return false
    if (byMonthDay && !inList(byMonthDay, facts.date, facts.monthDays)) return false
    return !byDay || dayMatches(facts)
  }
}

function timesOfDay(rule: RecurrenceRule, startMinutes: number) {
  const hours = rule.byHour ?? [Math.floor(startMinutes / 60)]
  const minutes = rule.byMinute ?? [startMinutes % 60]
  const times = hours.flatMap((hour) => minutes.map((minute) => hour * 60 + minute))
  return [...new Set(times)].toSorted((a, b) => a - b)
}

function periodsOf(rule: RecurrenceRule, startDay: number) {
  const { interval, frequency } = rule
  const start = civilOf(startDay)
  if (frequency === RecurrenceFrequency.daily) {
    return {
      firstFrom: (day: number) => Math.floor((day - startDay) / interval),
      firstDay: (period: number) => startDay + period * interval,
      days: (period: number, into: DayFacts[]) => {
        into.push(factsOf(startDay + period * interval))
      },
    }
  }
  if (frequency === RecurrenceFrequency.weekly) {
    const weekOne = startDay - ((weekdayOf(startDay) - (rule.weekStart ?? monday) + 7) % 7)
    const firstDay = (period: number) => weekOne + period * 7 * interval
    return {
      firstFrom: (day: number) => Math.floor((day - weekOne) / (7 * interval)),
      firstDay,
      days: (period: number, into: DayFacts[]) => {
        for (let day = firstDay(period); day < firstDay(period) + 7; day += 1) into.push(factsOf(day))
      },
    }
  }
  if (frequency === RecurrenceFrequency.monthly) {
    const firstMonth = start.year * 12 + start.month - 1
    const monthOf = (period: number) => firstMonth + period * interval
    return {
      firstFrom: (day: number) => {
        const { year, month } = civilOf(day)
        return Math.floor((year * 12 + month - 1 - firstMonth) / interval)
      },
      firstDay: (period: number) => dayOfCivil(Math.floor(monthOf(period) / 12), (monthOf(period) % 12) + 1, 1),
      days: (period: number, into: DayFacts[]) => {
        monthFacts(Math.floor(monthOf(period) / 12), (monthOf(period) % 12) + 1, into)
      },
    }
  }
  return {
    firstFrom: (day: number) => Math.floor((civilOf(day).year - start.year) / interval),
    firstDay: (period: number) => dayOfCivil(start.year + period * interval, 1, 1),
    days: (period: number, into: DayFacts[]) => {
      for (let month = 1; month <= 12; month += 1) monthFacts(start.year + period * interval, month, into)
    },
  }
}

function bySetPos(walls: number[], positions: readonly number[] | undefined) {
  if (!positions) return walls
  const picked = positions.flatMap((position) => {
    const wall = walls[position > 0 ? position - 1 : walls.length + position]
    return wall === undefined ? [] : [wall]
  })
  return [...new Set(picked)].toSorted((a, b) => a - b)
}

/** A rule time as a wall time on the series' zone. `end` reads a whole day as its last minute. */
function wallOfTime(time: RuleTime, zone: WallZone, end = false): number {
  if (time.kind === RuleTimeKind.date) return time.day * minutesPerDay + (end ? minutesPerDay - 1 : 0)
  if (time.kind === RuleTimeKind.utc) return zone.wallOf(time.instant)
  if (time.timeZone === undefined || time.timeZone === zone.timeZone) return time.wall
  return zone.wallOf(wallZone(time.timeZone).instantOf(time.wall))
}

/**
 * The dates of a rule from its first, `start` (a wall time; a day's midnight for an all-day series), in order. Without
 * a `COUNT` it starts at the period that reaches `from`, so a series that began years ago costs no more than a new one.
 * Spec (RFC 5545 3.8.5.3): `start` is always the first date and counts as one.
 */
function ruleDates(rule: RecurrenceRule, start: number, window: OccurrenceWindow): number[] {
  const { from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY, limit = Number.POSITIVE_INFINITY } = window
  const zone = window.zone ?? wallZone()
  const until = rule.until === undefined ? Number.POSITIVE_INFINITY : wallOfTime(rule.until, zone, true)
  const count = rule.count ?? Number.POSITIVE_INFINITY
  const startDay = Math.floor(start / minutesPerDay)
  const matches = compile(rule, startDay)
  const times = timesOfDay(rule, start - startDay * minutesPerDay)
  const periods = periodsOf(rule, startDay)
  const found: number[] = []
  if (start >= from && start < to && limit > 0) found.push(start)
  let counted = 1
  let period =
    rule.count === undefined && from > start ? Math.max(0, periods.firstFrom(Math.floor(from / minutesPerDay))) : 0
  let barren = 0
  const days: DayFacts[] = []
  while (counted < count && found.length < limit && barren < barrenPeriods[rule.frequency]) {
    if (periods.firstDay(period) * minutesPerDay >= Math.min(to, until + minutesPerDay)) break
    days.length = 0
    periods.days(period, days)
    const walls = bySetPos(
      days.filter(matches).flatMap(({ day }) => times.map((time) => day * minutesPerDay + time)),
      rule.bySetPos,
    )
    barren = walls.length === 0 ? barren + 1 : 0
    for (const wall of walls) {
      if (wall <= start) continue
      if (wall > until || wall >= to || counted >= count || found.length >= limit) return found
      counted += 1
      if (wall >= from) found.push(wall)
    }
    period += 1
  }
  return found
}

/**
 * The dates of a series in order: its rule's, its `RDATE`s and its first, less its `EXDATE`s (a skipped day skips
 * every time on it). `start` is a wall time on `window.zone`.
 */
function occurrencesOf(set: RecurrenceSet, start: number, window: OccurrenceWindow = {}): number[] {
  const zone = window.zone ?? wallZone()
  const { from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY, limit = Number.POSITIVE_INFINITY } = window
  const skipped = new Set(set.exdates.map((time) => wallOfTime(time, zone)))
  const skippedDays = new Set(set.exdates.flatMap((time) => (time.kind === RuleTimeKind.date ? [time.day] : [])))
  const kept = (wall: number) => !skipped.has(wall) && !skippedDays.has(Math.floor(wall / minutesPerDay))
  const added = set.rdates.map((time) => wallOfTime(time, zone)).filter((wall) => wall >= from && wall < to)
  const found: number[] = []
  let reach = from
  // Perf: reads in rounds of a few more than are wanted, so a limit with many skipped dates stays cheap.
  while (found.length < limit) {
    const round = Number.isFinite(limit) ? limit - found.length + set.exdates.length + 1 : undefined
    const walls = set.rule
      ? ruleDates(set.rule, start, { from: reach, to, limit: round, zone })
      : start >= reach && start < to
        ? [start]
        : []
    found.push(...walls.filter(kept))
    if (round === undefined || walls.length < round) break
    reach = walls.at(-1)! + 1
  }
  if (added.length === 0) return found.slice(0, limit)
  const merged = [...new Set([...found, ...added.filter(kept)])].toSorted((a, b) => a - b)
  return merged.slice(0, limit)
}

export { occurrencesOf, ruleDates, wallOfTime }
export type { OccurrenceWindow }
