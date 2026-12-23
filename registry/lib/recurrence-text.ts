import { civilOf, dayMs, minuteMs, minutesPerDay, wallZone, weekdayOf, type WallZone } from "@/lib/recurrence-days"
import { wallOfTime } from "@/lib/recurrence-expand"
import {
  RecurrenceFrequency,
  RecurrenceUnit,
  type RecurrenceRule,
  type RecurrenceSet,
  type RuleWeekday,
} from "@/lib/recurrence-rule"

/** What a rule counts in. */

/** The pieces of a sentence, each already in words or empty, for `sentence` to put in the language's order. */
type RecurrenceSentence = {
  /** "Every 2 weeks", "Monthly". */
  every: string
  /** "on Monday and Thursday", "on the last Friday", "on day 16". */
  on: string
  /** "in March and June", "except in August". */
  months: string
  /** "at 9:00". */
  at: string
  /** "until 30 June 2026", "10 times". */
  end: string
  /** "except 4 Aug and 11 Aug". */
  skipped: string
}

/**
 * Every word a repeat rule's sentence uses, in English by default. Names of days and months, times, dates and lists
 * come from the locale; these say how they join, so a language can change the order, the articles and the agreement.
 */
type RecurrenceTextLabels = {
  /** Without a rule. */
  once: string
  every: (unit: RecurrenceUnit, interval: number) => string
  /** Monday to Friday, daily or weekly. */
  everyWeekday: string
  /** A weekday among Monday to Friday, for "the last weekday of the month". */
  weekday: string
  onWeekdays: (days: string) => string
  /** Days of the month: 1 to 31, or -1 for the last. */
  onMonthDays: (days: readonly number[], list: (items: readonly string[]) => string) => string
  /** "the last Friday", "the second Tuesday". `day` is a weekday's name, or `weekday`. */
  nthWeekday: (nth: number, day: string) => string
  onNth: (days: string) => string
  /** "on the fourth Thursday of November". */
  onNthOfMonths: (days: string, months: string) => string
  /** A yearly date, like "December 16". */
  onDate: (date: string) => string
  inMonths: (months: string) => string
  exceptMonths: (months: string) => string
  /** Days of the year and week numbers, rarely used. */
  onYearDays: (days: readonly number[]) => string
  inWeeks: (weeks: readonly number[]) => string
  at: (times: string) => string
  until: (date: string) => string
  times: (count: number) => string
  skipping: (dates: string) => string
  sentence: (parts: RecurrenceSentence) => string
}

const englishOrdinals = ["", "first", "second", "third", "fourth", "fifth"]
const englishOrdinal = (n: number): string => {
  if (n === -1) return "last"
  if (n === -2) return "second-to-last"
  if (n < 0) return `${englishOrdinal(-n)}-to-last`
  if (n < englishOrdinals.length) return englishOrdinals[n]!
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")
  return `${String(n)}${suffix}`
}
const englishEvery: Record<RecurrenceUnit, string> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
  year: "Annually",
}

const recurrenceTextEnglish: RecurrenceTextLabels = {
  once: "Doesn't repeat",
  every: (unit, interval) => (interval === 1 ? englishEvery[unit] : `Every ${String(interval)} ${unit}s`),
  everyWeekday: "Every weekday",
  weekday: "weekday",
  onWeekdays: (days) => `on ${days}`,
  onMonthDays: (days, list) => {
    const [counted, last] = [days.filter((day) => day > 0), days.filter((day) => day < 0)]
    const words = [
      ...(counted.length > 0 ? [`day ${list(counted.map(String))}`] : []),
      ...last.map((day) => `the ${day === -1 ? "last" : englishOrdinal(day)} day`),
    ]
    return `on ${list(words)}`
  },
  nthWeekday: (nth, day) => `the ${englishOrdinal(nth)} ${day}`,
  onNth: (days) => `on ${days}`,
  onNthOfMonths: (days, months) => `on ${days} of ${months}`,
  onDate: (date) => `on ${date}`,
  inMonths: (months) => `in ${months}`,
  exceptMonths: (months) => `except in ${months}`,
  onYearDays: (days) => `on day ${days.join(", ")} of the year`,
  inWeeks: (weeks) => `in week ${weeks.join(", ")}`,
  at: (times) => `at ${times}`,
  until: (date) => `until ${date}`,
  times: (count) => (count === 1 ? "once" : `${String(count)} times`),
  skipping: (dates) => `except ${dates}`,
  sentence: ({ every, on, months, at, end, skipped }) =>
    [[every, on].filter(Boolean).join(" "), months, at, end, skipped].filter(Boolean).join(", "),
}

type TextOptions = {
  locale?: string | undefined
  labels?: Partial<RecurrenceTextLabels> | undefined
  /** An all-day series says no time. */
  allDay?: boolean | undefined
  zone?: WallZone | undefined
}

const formats = new Map<string, Intl.DateTimeFormat>()

function formatter(locale: string | undefined, options: Intl.DateTimeFormatOptions) {
  const key = `${locale ?? ""}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" })
    formats.set(key, format)
  }
  return format
}

const wordsByLocale = new Map<string | undefined, ReturnType<typeof wordsOf>>()

/** Names of days and months, times and lists in a locale, read on UTC so a wall time stays what it is. */
function localeWords(locale: string | undefined) {
  const known = wordsByLocale.get(locale)
  if (known) return known
  const words = wordsOf(locale)
  wordsByLocale.set(locale, words)
  return words
}

function wordsOf(locale: string | undefined) {
  const lists = new Intl.ListFormat(locale, { type: "conjunction" })
  const day = (number: number, options: Intl.DateTimeFormatOptions) => formatter(locale, options).format(number * dayMs)
  const sunday = 3
  return {
    list: (items: readonly string[]) => lists.format(items),
    weekday: (weekday: number, width: "long" | "short" | "narrow" = "long") =>
      day(sunday + weekday, { weekday: width }),
    month: (month: number, width: "long" | "short" = "long") =>
      formatter(locale, { month: width }).format(Date.UTC(2026, month - 1, 1)),
    time: (minutes: number) => formatter(locale, { hour: "numeric", minute: "2-digit" }).format(minutes * minuteMs),
    date: (wall: number) => day(Math.floor(wall / minutesPerDay), { day: "numeric", month: "long", year: "numeric" }),
    shortDate: (wall: number) => day(Math.floor(wall / minutesPerDay), { day: "numeric", month: "short" }),
    monthDay: (month: number, date: number) =>
      formatter(locale, { month: "long", day: "numeric" }).format(Date.UTC(2026, month - 1, date)),
  }
}

type Words = ReturnType<typeof wordsOf>

const unitOf: Record<RecurrenceFrequency, RecurrenceUnit> = {
  [RecurrenceFrequency.daily]: RecurrenceUnit.day,
  [RecurrenceFrequency.weekly]: RecurrenceUnit.week,
  [RecurrenceFrequency.monthly]: RecurrenceUnit.month,
  [RecurrenceFrequency.yearly]: RecurrenceUnit.year,
}

const workweek = [1, 2, 3, 4, 5]
const isWorkweek = (days: readonly RuleWeekday[]) =>
  days.length === 5 &&
  days.every(({ nth }) => nth === undefined) &&
  workweek.every((day) => days.some(({ weekday }) => weekday === day))

const inWeekOrder = (days: readonly RuleWeekday[]) =>
  days.toSorted((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7))

function onPart(rule: RecurrenceRule, start: number, labels: RecurrenceTextLabels, words: Words) {
  const days = rule.byDay
  const startDay = Math.floor(start / minutesPerDay)
  if (days?.length && rule.bySetPos?.length === 1 && days.every(({ nth }) => nth === undefined)) {
    const name = isWorkweek(days)
      ? labels.weekday
      : words.list(inWeekOrder(days).map(({ weekday }) => words.weekday(weekday)))
    return labels.onNth(labels.nthWeekday(rule.bySetPos[0]!, name))
  }
  if (days?.some(({ nth }) => nth !== undefined)) {
    const nths = words.list(days.map(({ weekday, nth }) => labels.nthWeekday(nth ?? 1, words.weekday(weekday))))
    const months = rule.byMonth
    if (rule.frequency !== RecurrenceFrequency.yearly || !months?.length || months.length >= 7)
      return labels.onNth(nths)
    return labels.onNthOfMonths(nths, words.list(months.toSorted((a, b) => a - b).map((month) => words.month(month))))
  }
  if (days?.length) return labels.onWeekdays(words.list(inWeekOrder(days).map(({ weekday }) => words.weekday(weekday))))
  if (rule.byMonthDay?.length) return labels.onMonthDays(rule.byMonthDay, words.list)
  if (rule.byYearDay?.length) return labels.onYearDays(rule.byYearDay)
  if (rule.frequency === RecurrenceFrequency.weekly) return labels.onWeekdays(words.weekday(weekdayOf(startDay)))
  if (rule.frequency === RecurrenceFrequency.monthly && !rule.byWeekNo) {
    return labels.onMonthDays([civilOf(startDay).date], words.list)
  }
  return ""
}

function monthsPart(rule: RecurrenceRule, start: number, labels: RecurrenceTextLabels, words: Words) {
  const months = rule.byMonth
  if (
    rule.frequency === RecurrenceFrequency.yearly &&
    !rule.byDay &&
    !rule.byMonthDay &&
    !rule.byYearDay &&
    !rule.byWeekNo
  ) {
    const { month, date } = civilOf(Math.floor(start / minutesPerDay))
    return labels.onDate(words.list((months ?? [month]).map((each) => words.monthDay(each, date))))
  }
  if (!months?.length) return rule.byWeekNo?.length ? labels.inWeeks(rule.byWeekNo) : ""
  const sorted = months.toSorted((a, b) => a - b)
  if (sorted.length >= 7) {
    const left = Array.from({ length: 12 }, (_, index) => index + 1).filter((month) => !sorted.includes(month))
    return labels.exceptMonths(words.list(left.map((month) => words.month(month))))
  }
  return labels.inMonths(words.list(sorted.map((month) => words.month(month))))
}

/**
 * A series in words, like "Weekly on Tuesday, except in August, at 9:00": its rule, its end and the dates it skips.
 * `start` is its first date as a wall time.
 */
function describeRecurrence(set: RecurrenceSet, start: number, options: TextOptions = {}): string {
  const labels = { ...recurrenceTextEnglish, ...options.labels }
  const { rule } = set
  if (!rule) return labels.once
  const words = localeWords(options.locale)
  const zone = options.zone ?? wallZone()
  const daily = rule.frequency === RecurrenceFrequency.daily || rule.frequency === RecurrenceFrequency.weekly
  const workdays = daily && rule.interval === 1 && rule.byDay !== undefined && isWorkweek(rule.byDay) && !rule.bySetPos
  const minutes = start - Math.floor(start / minutesPerDay) * minutesPerDay
  const hours = rule.byHour ?? [Math.floor(minutes / 60)]
  const times = hours.flatMap((hour) => (rule.byMinute ?? [minutes % 60]).map((minute) => hour * 60 + minute))
  const months = monthsPart(rule, start, labels, words)
  const nthOfMonths =
    rule.frequency === RecurrenceFrequency.yearly &&
    rule.byDay?.some(({ nth }) => nth !== undefined) &&
    (rule.byMonth?.length ?? 12) < 7
  const onDate = rule.frequency === RecurrenceFrequency.yearly && months.length > 0 && !rule.byMonth?.length
  const skipped = set.exdates.map((time) => wallOfTime(time, zone)).toSorted((a, b) => a - b)
  return labels.sentence({
    every: workdays ? labels.everyWeekday : labels.every(unitOf[rule.frequency], rule.interval),
    on: workdays || onDate ? (onDate ? months : "") : onPart(rule, start, labels, words),
    months: onDate || nthOfMonths ? "" : months,
    at: options.allDay ? "" : labels.at(words.list([...new Set(times)].toSorted((a, b) => a - b).map(words.time))),
    end:
      rule.count !== undefined
        ? labels.times(rule.count)
        : rule.until === undefined
          ? ""
          : labels.until(words.date(wallOfTime(rule.until, zone, true))),
    skipped: skipped.length > 0 ? labels.skipping(words.list(skipped.map(words.shortDate))) : "",
  })
}

export { describeRecurrence, localeWords, RecurrenceUnit, recurrenceTextEnglish }
export type { RecurrenceSentence, RecurrenceTextLabels }
