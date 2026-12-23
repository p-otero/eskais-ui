import { civilOf, dayOfIso, minutesPerDay, monthLength, weekdayOf, type WallZone } from "@/lib/recurrence-days"
import { occurrencesOf } from "@/lib/recurrence-expand"
import {
  formatRecurrence,
  formatRule,
  parseRecurrence,
  RecurrenceFrequency,
  RuleTimeKind,
  type RecurrenceRule,
  type RecurrenceSet,
  type RuleTime,
} from "@/lib/recurrence-rule"

/** Where a series starts: a wall time, or a day's midnight for one that lasts all day. */
type SeriesStart = { wall: number; allDay: boolean }

const wallPattern = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/u

/**
 * A start as an app writes it: a day (`2026-12-16`) for an all-day series, a wall time (`2026-12-16T09:00`) on the
 * field's zone, or an instant (a `Date`, ms or an ISO string with its offset). `undefined` when it isn't one.
 */
function seriesStartOf(start: unknown, zone: WallZone): SeriesStart | undefined {
  if (typeof start === "string") {
    const day = dayOfIso(start)
    if (day !== undefined) return { wall: day * minutesPerDay, allDay: true }
    const wall = wallPattern.exec(start)
    const wallDay = wall && !/(?:Z|[+-]\d{2}:?\d{2})$/u.test(start) ? dayOfIso(wall[1]!) : undefined
    if (wall && wallDay !== undefined) {
      return { wall: wallDay * minutesPerDay + Number(wall[2]) * 60 + Number(wall[3]), allDay: false }
    }
  }
  const instant =
    start instanceof Date ? start.getTime() : typeof start === "number" ? start : Date.parse(String(start))
  return Number.isNaN(instant) ? undefined : { wall: zone.wallOf(instant), allDay: false }
}

/** The repeats offered first, each for the start: they name its weekday, its day of the month and its date. */
const RecurrencePreset = {
  daily: "daily",
  weekdays: "weekdays",
  weekly: "weekly",
  monthlyByDate: "monthly-date",
  monthlyByWeekday: "monthly-weekday",
  monthlyByLastWeekday: "monthly-last-weekday",
  yearly: "yearly",
} as const
type RecurrencePreset = (typeof RecurrencePreset)[keyof typeof RecurrencePreset]

/** Which of its weekday in its month a day is: 1 the first, and whether it is the last too. */
function nthOf(day: number) {
  const { year, month, date } = civilOf(day)
  return { nth: Math.ceil(date / 7), last: date + 7 > monthLength(year, month) }
}

const ruleOf = (frequency: RecurrenceFrequency, more: Partial<RecurrenceRule> = {}): RecurrenceRule => ({
  frequency,
  interval: 1,
  ...more,
})

function presetsOf({ wall }: SeriesStart): { preset: RecurrencePreset; rule: RecurrenceRule }[] {
  const day = Math.floor(wall / minutesPerDay)
  const weekday = weekdayOf(day)
  const { nth, last } = nthOf(day)
  return [
    { preset: RecurrencePreset.daily, rule: ruleOf(RecurrenceFrequency.daily) },
    {
      preset: RecurrencePreset.weekdays,
      rule: ruleOf(RecurrenceFrequency.weekly, { byDay: [1, 2, 3, 4, 5].map((each) => ({ weekday: each })) }),
    },
    { preset: RecurrencePreset.weekly, rule: ruleOf(RecurrenceFrequency.weekly, { byDay: [{ weekday }] }) },
    { preset: RecurrencePreset.monthlyByDate, rule: ruleOf(RecurrenceFrequency.monthly) },
    ...(nth <= 4
      ? [
          {
            preset: RecurrencePreset.monthlyByWeekday,
            rule: ruleOf(RecurrenceFrequency.monthly, { byDay: [{ weekday, nth }] }),
          },
        ]
      : []),
    ...(last
      ? [
          {
            preset: RecurrencePreset.monthlyByLastWeekday,
            rule: ruleOf(RecurrenceFrequency.monthly, { byDay: [{ weekday, nth: -1 }] }),
          },
        ]
      : []),
    { preset: RecurrencePreset.yearly, rule: ruleOf(RecurrenceFrequency.yearly) },
  ]
}

const shapeOf = (rule: RecurrenceRule) => formatRule({ ...rule, count: undefined, until: undefined })

/** The preset a rule is, ignoring its end; `undefined` for a rule of its own. */
function presetOf(rule: RecurrenceRule | undefined, start: SeriesStart) {
  if (!rule) return undefined
  const shape = shapeOf(rule)
  return presetsOf(start).find((each) => shapeOf(each.rule) === shape)?.preset
}

/** How a series ends. */
const RecurrenceEnd = { never: "never", until: "until", count: "count" } as const
type RecurrenceEnd = (typeof RecurrenceEnd)[keyof typeof RecurrenceEnd]

const endOf = (rule: RecurrenceRule | undefined): RecurrenceEnd =>
  rule?.count !== undefined
    ? RecurrenceEnd.count
    : rule?.until !== undefined
      ? RecurrenceEnd.until
      : RecurrenceEnd.never

/** The last day a series can happen on: through the end of that day on the zone, a whole day when it lasts all day. */
function untilOf(day: number, start: SeriesStart, zone: WallZone): RuleTime {
  if (start.allDay) return { kind: RuleTimeKind.date, day }
  return { kind: RuleTimeKind.utc, instant: zone.instantOf((day + 1) * minutesPerDay) - 1000 }
}

/** The day an `UNTIL` falls on, on the zone. */
function untilDay(time: RuleTime, zone: WallZone) {
  if (time.kind === RuleTimeKind.date) return time.day
  const wall = time.kind === RuleTimeKind.utc ? zone.wallOf(time.instant) : time.wall
  return Math.floor(wall / minutesPerDay)
}

/** The series with another rule, keeping only the skipped dates the new rule still has. */
function withRule(set: RecurrenceSet, rule: RecurrenceRule | undefined, start: SeriesStart, zone: WallZone) {
  if (!rule) return { ...set, rule: undefined, exdates: [] }
  const bare = { ...set, rule, exdates: [] }
  const exdates = set.exdates.filter((time) => {
    const wall =
      time.kind === RuleTimeKind.utc
        ? zone.wallOf(time.instant)
        : time.kind === RuleTimeKind.wall
          ? time.wall
          : time.day * minutesPerDay
    return (
      occurrencesOf(bare, start.wall, {
        from: wall,
        to: wall + (time.kind === RuleTimeKind.date ? minutesPerDay : 1),
        zone,
        limit: 1,
      }).length > 0
    )
  })
  return { ...set, rule, exdates }
}

const emptySet: RecurrenceSet = { rule: undefined, exdates: [], rdates: [], other: [] }

/** The lines read back, or nothing for lines it can't read (the field then shows them as a rule of their own). */
function readLines(lines: readonly string[] | undefined): { set: RecurrenceSet; error: string | undefined } {
  if (!lines?.length) return { set: emptySet, error: undefined }
  try {
    return { set: parseRecurrence(lines), error: undefined }
  } catch (error) {
    return { set: emptySet, error: error instanceof Error ? error.message : String(error) }
  }
}

const linesOf = (set: RecurrenceSet) => formatRecurrence(set)

/** A date of the series as the field skips it: its wall time on the series' zone, or its day. */
function skipTime(wall: number, start: SeriesStart, zone: WallZone): RuleTime {
  if (start.allDay) return { kind: RuleTimeKind.date, day: Math.floor(wall / minutesPerDay) }
  return { kind: RuleTimeKind.wall, wall, ...(zone.timeZone === undefined ? {} : { timeZone: zone.timeZone }) }
}

export {
  emptySet,
  endOf,
  linesOf,
  nthOf,
  presetOf,
  presetsOf,
  readLines,
  RecurrenceEnd,
  RecurrencePreset,
  seriesStartOf,
  skipTime,
  untilDay,
  untilOf,
  withRule,
}
export type { SeriesStart }
