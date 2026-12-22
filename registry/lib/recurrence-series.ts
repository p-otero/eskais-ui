import { minuteMs, minutesPerDay, type WallZone } from "@/lib/recurrence-days"
import { ruleDates, wallOfTime } from "@/lib/recurrence-expand"
import { RuleTimeKind, type RecurrenceRule, type RecurrenceSet, type RuleTime } from "@/lib/recurrence-rule"

/** Which dates of a series an act reaches: the one, it and the ones after it, or all of them. */
const SeriesScope = { single: "single", following: "following", all: "all" } as const
type SeriesScope = (typeof SeriesScope)[keyof typeof SeriesScope]

const seriesScopes = Object.values(SeriesScope)

/** Where a series' times are: the zone its wall times are on, and whether it takes whole days. */
type SeriesPlace = { zone: WallZone; allDay: boolean }

const timeAt = (wall: number, { zone, allDay }: SeriesPlace): RuleTime =>
  allDay
    ? { kind: RuleTimeKind.date, day: Math.floor(wall / minutesPerDay) }
    : { kind: RuleTimeKind.wall, wall, ...(zone.timeZone === undefined ? {} : { timeZone: zone.timeZone }) }

const sameWall = (time: RuleTime, wall: number, place: SeriesPlace) =>
  time.kind === RuleTimeKind.date
    ? time.day === Math.floor(wall / minutesPerDay)
    : wallOfTime(time, place.zone) === wall

/** The series without one of its dates, as an `EXDATE`. */
function skipOccurrence(set: RecurrenceSet, wall: number, place: SeriesPlace): RecurrenceSet {
  if (set.exdates.some((time) => sameWall(time, wall, place))) return set
  return { ...set, exdates: [...set.exdates, timeAt(wall, place)] }
}

/** The series with a date it skipped back. */
function keepOccurrence(set: RecurrenceSet, wall: number, place: SeriesPlace): RecurrenceSet {
  return { ...set, exdates: set.exdates.filter((time) => !sameWall(time, wall, place)) }
}

function untilBefore(rule: RecurrenceRule, at: number, place: SeriesPlace): RuleTime {
  if (place.allDay) return { kind: RuleTimeKind.date, day: Math.floor(at / minutesPerDay) - 1 }
  return { kind: RuleTimeKind.utc, instant: place.zone.instantOf(at) - 1000 }
}

/**
 * A series cut at one of its dates, `at`: the dates before it, ending just before it (`UNTIL`, or what is left of its
 * `COUNT`), and the dates from it on, with the rest of its count. `before` is `null` when `at` is its first date.
 */
function splitSeries(set: RecurrenceSet, start: number, at: number, place: SeriesPlace) {
  const { rule } = set
  const earlier = (time: RuleTime) => wallOfTime(time, place.zone) < at
  const later = (time: RuleTime) => !earlier(time)
  const after: RecurrenceSet = { ...set, exdates: set.exdates.filter(later), rdates: set.rdates.filter(later) }
  if (at <= start || !rule) return { before: null, after }
  const rest = { ...set, exdates: set.exdates.filter(earlier), rdates: set.rdates.filter(earlier) }
  if (rule.count !== undefined) {
    const counted = ruleDates(rule, start, { to: at, zone: place.zone }).length
    return {
      before: { ...rest, rule: { ...rule, count: counted } },
      after: { ...after, rule: { ...rule, count: Math.max(1, rule.count - counted) } },
    }
  }
  const ends = rule.until !== undefined && wallOfTime(rule.until, place.zone, true) < at
  return { before: { ...rest, rule: ends ? rule : { ...rule, until: untilBefore(rule, at, place) } }, after }
}

const wrapWeekday = (weekday: number, days: number) => (((weekday + days) % 7) + 7) % 7

function shiftedRule(rule: RecurrenceRule, days: number, minutes: number): RecurrenceRule {
  const shifted: RecurrenceRule = { ...rule }
  if (days !== 0 && rule.byDay) {
    shifted.byDay = rule.byDay.map(({ weekday, nth }) => ({ weekday: wrapWeekday(weekday, days), nth }))
  }
  const monthDays = rule.byMonthDay?.map((day) => (day > 0 ? day + days : day))
  if (days !== 0 && monthDays?.every((day) => day < 0 || (day >= 1 && day <= 28))) shifted.byMonthDay = monthDays
  if (minutes !== 0 && rule.byHour?.length === 1 && (rule.byMinute?.length ?? 1) === 1) {
    const time = rule.byHour[0]! * 60 + (rule.byMinute?.[0] ?? 0) + minutes
    const inDay = ((time % minutesPerDay) + minutesPerDay) % minutesPerDay
    shifted.byHour = [Math.floor(inDay / 60)]
    if (rule.byMinute) shifted.byMinute = [inDay % 60]
  }
  return shifted
}

function shiftedTime(time: RuleTime, days: number, minutes: number): RuleTime {
  if (time.kind === RuleTimeKind.date) return { ...time, day: time.day + days }
  if (time.kind === RuleTimeKind.wall) return { ...time, wall: time.wall + days * minutesPerDay + minutes }
  return { ...time, instant: time.instant + (days * minutesPerDay + minutes) * minuteMs }
}

/**
 * A series moved by `days` and `minutes` on the wall, as its first date moves: the weekdays and days of the month it
 * names follow, and so do the dates it skips and adds. Its end stays.
 */
function shiftSeries(set: RecurrenceSet, days: number, minutes: number): RecurrenceSet {
  if (days === 0 && minutes === 0) return set
  return {
    ...set,
    rule: set.rule ? shiftedRule(set.rule, days, minutes) : undefined,
    exdates: set.exdates.map((time) => shiftedTime(time, days, minutes)),
    rdates: set.rdates.map((time) => shiftedTime(time, days, minutes)),
  }
}

export { keepOccurrence, SeriesScope, seriesScopes, shiftSeries, skipOccurrence, splitSeries }
export type { SeriesPlace }
