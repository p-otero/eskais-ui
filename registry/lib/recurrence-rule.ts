import { dayOfCivil, isoDay, minuteMs, minutesPerDay, pad } from "@/lib/recurrence-days"

/** How often a rule repeats, as RFC 5545's `FREQ` writes it. */
/** The period a rule repeats over, as its text names it. */
const RecurrenceUnit = { day: "day", week: "week", month: "month", year: "year" } as const
type RecurrenceUnit = (typeof RecurrenceUnit)[keyof typeof RecurrenceUnit]

const RecurrenceFrequency = { daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY" } as const
type RecurrenceFrequency = (typeof RecurrenceFrequency)[keyof typeof RecurrenceFrequency]

/** What a time in a rule is: a whole day, a wall time (on its `timeZone`, else the event's), or a UTC instant. */
const RuleTimeKind = { date: "date", wall: "wall", utc: "utc" } as const
type RuleTimeKind = (typeof RuleTimeKind)[keyof typeof RuleTimeKind]

type RuleTime =
  | { kind: typeof RuleTimeKind.date; day: number }
  | { kind: typeof RuleTimeKind.wall; wall: number; timeZone?: string | undefined }
  | { kind: typeof RuleTimeKind.utc; instant: number }

/** A weekday, 0 Sunday to 6 Saturday, and which of the month's or year's it is: 1 the first, -1 the last. */
type RuleWeekday = { weekday: number; nth?: number | undefined }

/** An `RRULE`: every part RFC 5545 gives a rule that repeats by days. */
type RecurrenceRule = {
  frequency: RecurrenceFrequency
  /** Every how many days, weeks, months or years. */
  interval: number
  /** How many dates in all, the first included. */
  count?: number | undefined
  /** The last time it can happen, included. */
  until?: RuleTime | undefined
  /** 1 to 12. */
  byMonth?: readonly number[] | undefined
  byWeekNo?: readonly number[] | undefined
  byYearDay?: readonly number[] | undefined
  /** 1 to 31, or -1 the last day to -31. */
  byMonthDay?: readonly number[] | undefined
  byDay?: readonly RuleWeekday[] | undefined
  byHour?: readonly number[] | undefined
  byMinute?: readonly number[] | undefined
  bySetPos?: readonly number[] | undefined
  /** The day weeks start on, 0 Sunday to 6 Saturday; Monday when it isn't written. */
  weekStart?: number | undefined
}

/** A series as lines: the rule, the dates it skips (`EXDATE`), the dates it adds (`RDATE`) and the lines it keeps. */
type RecurrenceSet = {
  rule: RecurrenceRule | undefined
  exdates: readonly RuleTime[]
  rdates: readonly RuleTime[]
  /** Lines it doesn't read, written back as they came. */
  other: readonly string[]
}

const weekdayCodes = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const
const frequencies = Object.values(RecurrenceFrequency)
const unsupported = new Set(["HOURLY", "MINUTELY", "SECONDLY"])

const isFrequency = (value: string): value is RecurrenceFrequency => frequencies.some((known) => known === value)

function integers(name: string, text: string, min: number, max: number, signed: boolean): number[] {
  return text.split(",").map((part) => {
    const value = Number(part)
    const fits = Number.isInteger(value) && Math.abs(value) >= min && Math.abs(value) <= max
    if (!fits || (!signed && value < 0) || part.trim() === "") {
      throw new RangeError(`${name} takes ${signed ? "±" : ""}${String(min)} to ${String(max)}, not "${part}".`)
    }
    return value
  })
}

const weekdayPattern = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/u

function weekdayOfCode(code: string): number {
  const index = weekdayCodes.findIndex((known) => known === code)
  if (index < 0) throw new RangeError(`WKST takes SU, MO, TU, WE, TH, FR or SA, not "${code}".`)
  return index
}

function ruleWeekdays(text: string): RuleWeekday[] {
  return text.split(",").map((part) => {
    const match = weekdayPattern.exec(part.trim().toUpperCase())
    if (!match) throw new RangeError(`BYDAY takes days like MO, 2TU or -1FR, not "${part}".`)
    const nth = match[1] === undefined ? undefined : Number(match[1])
    if (nth === 0 || (nth !== undefined && Math.abs(nth) > 53)) {
      throw new RangeError(`BYDAY counts from 1 to 53 or -1 to -53, not "${part}".`)
    }
    return { weekday: weekdayOfCode(match[2]!), ...(nth === undefined ? {} : { nth }) }
  })
}

const timePattern = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/u

/** One date or time as RFC 5545 writes it: `20260310`, `20260310T090000` or `20260310T080000Z`. */
function parseRuleTime(text: string, timeZone?: string): RuleTime {
  const match = timePattern.exec(text.trim())
  if (!match) throw new RangeError(`"${text}" isn't a date like 20260310 or a time like 20260310T090000Z.`)
  const day = dayOfCivil(Number(match[1]), Number(match[2]), Number(match[3]))
  if (match[4] === undefined) return { kind: RuleTimeKind.date, day }
  const wall = day * minutesPerDay + Number(match[4]) * 60 + Number(match[5])
  if (match[7] === "Z") return { kind: RuleTimeKind.utc, instant: (wall * 60 + Number(match[6])) * 1000 }
  return { kind: RuleTimeKind.wall, wall, ...(timeZone === undefined ? {} : { timeZone }) }
}

function formatWall(wall: number) {
  const day = Math.floor(wall / minutesPerDay)
  const minutes = wall - day * minutesPerDay
  return `${isoDay(day).replaceAll("-", "")}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`
}

function formatRuleTime(time: RuleTime): string {
  if (time.kind === RuleTimeKind.date) return isoDay(time.day).replaceAll("-", "")
  if (time.kind === RuleTimeKind.wall) return formatWall(time.wall)
  const seconds = Math.floor(time.instant / 1000) % 60
  return `${formatWall(Math.floor(time.instant / minuteMs)).slice(0, -2)}${pad((seconds + 60) % 60)}Z`
}

/** Reads an `RRULE`, with or without its `RRULE:` name. Throws a `RangeError` that says what it can't read. */
function parseRule(text: string): RecurrenceRule {
  const body = text.trim().replace(/^RRULE:/iu, "")
  const parts = new Map<string, string>()
  for (const part of body.split(";")) {
    if (part.trim() === "") continue
    const [name, value] = part.split("=")
    if (!name || value === undefined) throw new RangeError(`"${part}" isn't a rule part like FREQ=WEEKLY.`)
    parts.set(name.trim().toUpperCase(), value.trim())
  }
  const freq = (parts.get("FREQ") ?? "").toUpperCase()
  if (unsupported.has(freq)) throw new RangeError(`FREQ=${freq} isn't supported: a rule repeats by days or longer.`)
  if (!isFrequency(freq)) throw new RangeError("A rule needs FREQ=DAILY, WEEKLY, MONTHLY or YEARLY.")
  if (parts.has("COUNT") && parts.has("UNTIL")) throw new RangeError("A rule ends by COUNT or UNTIL, not both.")
  const second = parts.get("BYSECOND")
  if (second !== undefined && second !== "0") throw new RangeError("BYSECOND isn't supported: times are in minutes.")
  const list = (name: string, min: number, max: number, signed: boolean) => {
    const value = parts.get(name)
    return value === undefined ? undefined : integers(name, value, min, max, signed)
  }
  const [interval] = list("INTERVAL", 1, 10_000, false) ?? [1]
  const [count] = list("COUNT", 1, 100_000, false) ?? []
  const until = parts.get("UNTIL")
  const byDay = parts.get("BYDAY")
  const weekStart = parts.get("WKST")
  return {
    frequency: freq,
    interval: interval ?? 1,
    ...(count === undefined ? {} : { count }),
    ...(until === undefined ? {} : { until: parseRuleTime(until) }),
    ...withList("byMonth", list("BYMONTH", 1, 12, false)),
    ...withList("byWeekNo", list("BYWEEKNO", 1, 53, true)),
    ...withList("byYearDay", list("BYYEARDAY", 1, 366, true)),
    ...withList("byMonthDay", list("BYMONTHDAY", 1, 31, true)),
    ...withList("byDay", byDay === undefined ? undefined : ruleWeekdays(byDay)),
    ...withList("byHour", list("BYHOUR", 0, 23, false)),
    ...withList("byMinute", list("BYMINUTE", 0, 59, false)),
    ...withList("bySetPos", list("BYSETPOS", 1, 366, true)),
    ...(weekStart === undefined ? {} : { weekStart: weekdayOfCode(weekStart.toUpperCase()) }),
  }
}

function withList<Key extends string, Value>(key: Key, value: Value | undefined): Partial<Record<Key, Value>> {
  const entry: Partial<Record<Key, Value>> = {}
  if (value !== undefined) entry[key] = value
  return entry
}

const joined = (values: readonly number[] | undefined) => (values?.length ? values.join(",") : undefined)

/** Writes a rule as `RRULE:FREQ=…`, its parts in RFC 5545's order. */
function formatRule(rule: RecurrenceRule): string {
  const parts: [string, string | undefined][] = [
    ["FREQ", rule.frequency],
    ["INTERVAL", rule.interval > 1 ? String(rule.interval) : undefined],
    ["COUNT", rule.count === undefined ? undefined : String(rule.count)],
    ["UNTIL", rule.until === undefined ? undefined : formatRuleTime(rule.until)],
    ["BYMONTH", joined(rule.byMonth)],
    ["BYWEEKNO", joined(rule.byWeekNo)],
    ["BYYEARDAY", joined(rule.byYearDay)],
    ["BYMONTHDAY", joined(rule.byMonthDay)],
    [
      "BYDAY",
      rule.byDay?.length
        ? rule.byDay
            .map(({ weekday, nth }) => `${nth === undefined ? "" : String(nth)}${weekdayCodes[weekday]!}`)
            .join(",")
        : undefined,
    ],
    ["BYHOUR", joined(rule.byHour)],
    ["BYMINUTE", joined(rule.byMinute)],
    ["BYSETPOS", joined(rule.bySetPos)],
    ["WKST", rule.weekStart === undefined ? undefined : weekdayCodes[rule.weekStart]],
  ]
  return `RRULE:${parts.flatMap(([name, value]) => (value === undefined ? [] : [`${name}=${value}`])).join(";")}`
}

const linePattern = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/iu

function paramsOf(text: string) {
  const params = new Map<string, string>()
  for (const param of text.split(";")) {
    const [name, value] = param.split("=")
    if (name && value !== undefined) params.set(name.toUpperCase(), value.replace(/^"|"$/gu, ""))
  }
  return params
}

function timesOf(params: string, values: string): RuleTime[] {
  const read = paramsOf(params)
  return values.split(",").map((value) => parseRuleTime(value, read.get("TZID")))
}

/**
 * Reads a series from its lines, as Google Calendar's `recurrence` holds them: `RRULE:…`, `EXDATE;TZID=…:…` and
 * `RDATE…`. A bare rule (`FREQ=…`) reads too. Throws a `RangeError` that says what it can't read.
 */
function parseRecurrence(lines: readonly string[] | string): RecurrenceSet {
  let rule: RecurrenceRule | undefined
  const [exdates, rdates, other]: [RuleTime[], RuleTime[], string[]] = [[], [], []]
  const all = typeof lines === "string" ? lines.split(/\r?\n/u) : lines
  for (const raw of all) {
    const line = raw.trim()
    if (line === "") continue
    if (/^FREQ=/iu.test(line)) {
      rule = parseRule(line)
      continue
    }
    const [, found = "", params = "", value = ""] = linePattern.exec(line) ?? []
    const name = found.toUpperCase()
    if (name === "RRULE") rule = parseRule(value)
    else if (name === "EXDATE") exdates.push(...timesOf(params.slice(1), value))
    else if (name === "RDATE") rdates.push(...timesOf(params.slice(1), value))
    else other.push(line)
  }
  return { rule, exdates, rdates, other }
}

function timeLines(name: string, times: readonly RuleTime[]): string[] {
  const groups = new Map<string, string[]>()
  for (const time of times) {
    const params =
      time.kind === RuleTimeKind.date
        ? ";VALUE=DATE"
        : time.kind === RuleTimeKind.wall && time.timeZone !== undefined
          ? `;TZID=${time.timeZone}`
          : ""
    groups.set(params, [...(groups.get(params) ?? []), formatRuleTime(time)])
  }
  return [...groups].map(([params, values]) => `${name}${params}:${values.join(",")}`)
}

/** Writes a series as lines: its rule, then `EXDATE` and `RDATE` grouped by kind and zone, then the lines it kept. */
function formatRecurrence({ rule, exdates, rdates, other }: RecurrenceSet): string[] {
  return [...(rule ? [formatRule(rule)] : []), ...timeLines("EXDATE", exdates), ...timeLines("RDATE", rdates), ...other]
}

export {
  RecurrenceUnit,
  formatRecurrence,
  formatRule,
  formatRuleTime,
  parseRecurrence,
  parseRule,
  parseRuleTime,
  RecurrenceFrequency,
  RuleTimeKind,
  weekdayCodes,
}
export type { RecurrenceRule, RecurrenceSet, RuleTime, RuleWeekday }
