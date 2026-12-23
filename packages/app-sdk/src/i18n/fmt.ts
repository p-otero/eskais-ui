import { isFunction, isNumber, isString } from "../core/guards.ts"
import { MoneyUnits } from "../field/field-constants.ts"
import { currencyDigits, minorUnitsText, unknownAmount } from "../money/amount.ts"
import { appMoney } from "../money/app-money.ts"
import { definedLocales } from "./current-locale.ts"
import type { Locale } from "./locale.ts"
import { plainDate, type PlainDate } from "./plain-date.ts"
import { DateLength, isDateFormat, isNumberFormat } from "./format-value.ts"

export { DateLength, isDateFormat, isNumberFormat } from "./format-value.ts"

export const ListJoin = { and: "conjunction", or: "disjunction", unit: "unit" } as const
export type ListJoin = (typeof ListJoin)[keyof typeof ListJoin]

/** `auto` says "yesterday" and "now", `always` says "1 day ago". */
export const RelativeNumeric = { auto: "auto", always: "always" } as const
export type RelativeNumeric = (typeof RelativeNumeric)[keyof typeof RelativeNumeric]

/** How a duration's units are written: "1 hour, 29 minutes", "1 hr, 29 min" or "1h 29m". */
export const DurationStyle = { long: "long", short: "short", narrow: "narrow" } as const
export type DurationStyle = (typeof DurationStyle)[keyof typeof DurationStyle]

export const DurationUnit = { day: "day", hour: "hour", minute: "minute", second: "second" } as const
export type DurationUnit = (typeof DurationUnit)[keyof typeof DurationUnit]

export type DurationOptions = {
  /** Default `DurationStyle.narrow`: "1h 29m". */
  style?: DurationStyle
  /** How many units it shows at most, from the largest that isn't zero. Default 2. */
  maxUnits?: number
  /** The smallest unit it shows; what's below it is dropped, never rounded up. Default `DurationUnit.second`. */
  smallestUnit?: DurationUnit
  /** The largest unit it shows; what's above it counts in it: `DurationUnit.hour` prints two days as "48h". */
  largestUnit?: DurationUnit
}

export type FormatOptions = {
  /** IANA zone. Default the locale's, else `UTC`, never the runtime's. */
  timeZone?: string
  /** The ISO 4217 code `currency` uses when given none. Default the app's, `defineApp({ money })`. */
  currency?: string
}

export type DateInput = Date | number | string

export type RelativeOptions = {
  /** Default `Date.now()`. */
  now?: DateInput
  /** Default `RelativeNumeric.auto`. */
  numeric?: RelativeNumeric
}

/**
 * `minorUnits` reads the value as whole minor units (cents) and prints every decimal of the currency. Default what the
 * app keeps, `defineApp({ money })`; `false` is for an amount that isn't kept so.
 */
export type CurrencyOptions = Intl.NumberFormatOptions & { minorUnits?: boolean }

export type Formatter = {
  readonly locale: string
  readonly timeZone: string
  /** A `YYYY-MM-DD` string is a calendar day, printed as `day` prints it; anything else in the zone. */
  date(value: DateInput, length?: DateLength): string
  /**
   * A calendar day that never moves with a zone: `"2026-12-06"` is Dec 6 everywhere. An instant (a `Date`, a number,
   * a date-time) prints the day it falls on in the formatter's zone.
   */
  day(value: PlainDate | Date | number, length?: DateLength): string
  time(value: DateInput, length?: DateLength): string
  dateTime(value: DateInput, length?: DateLength): string
  /** In the largest unit that fits. */
  relative(value: DateInput, options?: RelativeOptions): string
  number(value: number, options?: Intl.NumberFormatOptions): string
  /**
   * An amount as the app keeps it, in its currency: `currency(1234)` is "€12.34" in an app of cents in euros. The second
   * argument is the record's own currency, and one it doesn't say (`undefined`, `null`, empty) never takes the app's: the
   * number says that its currency is unknown.
   */
  currency(value: number): string
  currency(value: number, options: CurrencyOptions): string
  currency(value: number, currency: string | null | undefined, options?: CurrencyOptions): string
  /** `0.42` as "42%". */
  percent(value: number, fractionDigits?: number): string
  /** In the largest decimal unit under 1000 of it: "1.5 MB". */
  fileSize(bytes: number): string
  /**
   * A length of time in milliseconds, its sign ignored: "1h 29m". Through `Intl.DurationFormat` where the runtime has
   * it, else the same CLDR units joined by `Intl.ListFormat`.
   */
  duration(milliseconds: number, options?: DurationOptions): string
  list(items: readonly string[], join?: ListJoin): string
}

const defaultZone = "UTC"

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat | Intl.ListFormat>()

function cached<Format extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.RelativeTimeFormat | Intl.ListFormat>(
  key: string,
  make: () => Format,
  is: (value: unknown) => value is Format,
): Format {
  const known = formats.get(key)
  if (is(known)) return known
  const made = make()
  formats.set(key, made)
  return made
}

const isRelativeFormat = (value: unknown): value is Intl.RelativeTimeFormat => value instanceof Intl.RelativeTimeFormat
const isListFormat = (value: unknown): value is Intl.ListFormat => value instanceof Intl.ListFormat

function toTime(value: DateInput): number {
  if (value instanceof Date) return value.getTime()
  if (isNumber(value)) return value
  return new Date(value).getTime()
}

const second = 1000
const minute = 60 * second
const hour = 60 * minute
const day = 24 * hour

const units: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["year", 365 * day],
  ["month", 30 * day],
  ["week", 7 * day],
  ["day", day],
  ["hour", hour],
  ["minute", minute],
  ["second", second],
]

const sizeUnits = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte", "petabyte"] as const

const durationUnits = (): readonly (readonly [DurationUnit, number, keyof DurationRecord])[] => [
  [DurationUnit.day, day, "days"],
  [DurationUnit.hour, hour, "hours"],
  [DurationUnit.minute, minute, "minutes"],
  [DurationUnit.second, second, "seconds"],
]

type DurationRecord = { days?: number; hours?: number; minutes?: number; seconds?: number }

type DurationFormatConstructor = new (
  locale: string,
  options: { style: DurationStyle },
) => { format(duration: DurationRecord): string }

const isDurationFormatConstructor = (value: unknown): value is DurationFormatConstructor => isFunction(value)

function durationFormatConstructor(): DurationFormatConstructor | undefined {
  const candidate: unknown = Reflect.get(Intl, "DurationFormat")
  return isDurationFormatConstructor(candidate) ? candidate : undefined
}

const durationFormats = new Map<string, InstanceType<DurationFormatConstructor>>()

function durationFormat(DurationFormat: DurationFormatConstructor, code: string, style: DurationStyle) {
  const key = `${code}|${style}`
  const known = durationFormats.get(key)
  if (known) return known
  const made = new DurationFormat(code, { style })
  durationFormats.set(key, made)
  return made
}

function durationParts(milliseconds: number, options: DurationOptions) {
  const all = durationUnits()
  const smallest = all.findIndex(([unit]) => unit === (options.smallestUnit ?? DurationUnit.second))
  const largest = all.findIndex(([unit]) => unit === (options.largestUnit ?? DurationUnit.day))
  const kept = all.slice(Math.min(largest, smallest), smallest + 1)
  let rest = Math.abs(milliseconds)
  const parts: (readonly [DurationUnit, number, keyof DurationRecord])[] = []
  for (const [unit, length, key] of kept) {
    const amount = Math.floor(rest / length)
    rest -= amount * length
    if (amount > 0 || parts.length > 0) parts.push([unit, amount, key])
  }
  const shown = parts.slice(0, Math.max(1, options.maxUnits ?? 2)).filter(([, amount]) => amount > 0)
  const last = kept[kept.length - 1]!
  return shown.length > 0 ? shown : [[last[0], 0, last[2]] as const]
}

function json(options: object) {
  return JSON.stringify(options)
}

/** Takes a `Locale`'s `timeZone`. Prints the same on the server and in the browser. */
export function format(locale: string | Locale, options: FormatOptions = {}): Formatter {
  const code = isString(locale) ? locale : locale.code
  const timeZone = options.timeZone ?? (isString(locale) ? undefined : locale.timeZone) ?? defaultZone
  const numbers = (given: Intl.NumberFormatOptions) =>
    cached(`n|${code}|${json(given)}`, () => new Intl.NumberFormat(code, given), isNumberFormat)
  const dates = (given: Intl.DateTimeFormatOptions) =>
    cached(
      `d|${code}|${timeZone}|${json(given)}`,
      () => new Intl.DateTimeFormat(code, { ...given, timeZone }),
      isDateFormat,
    )
  const days = (length: DateLength) =>
    cached(
      `day|${code}|${length}`,
      () => new Intl.DateTimeFormat(code, { dateStyle: length, timeZone: "UTC" }),
      isDateFormat,
    )
  const calendarDay = (value: PlainDate | Date | number, length: DateLength = DateLength.medium) => {
    const shown = plainDate.is(value) ? value : plainDate.of(value, timeZone)
    return days(length).format(plainDate.toUtc(shown))
  }
  const relatives = (numeric: RelativeNumeric) =>
    cached(`r|${code}|${numeric}`, () => new Intl.RelativeTimeFormat(code, { numeric }), isRelativeFormat)
  const lists = (type: ListJoin) => cached(`l|${code}|${type}`, () => new Intl.ListFormat(code, { type }), isListFormat)
  const unitLists = (style: DurationStyle) =>
    cached(`lu|${code}|${style}`, () => new Intl.ListFormat(code, { type: "unit", style }), isListFormat)

  return {
    locale: code,
    timeZone,
    date: (value, length = DateLength.medium) =>
      plainDate.is(value) ? calendarDay(value, length) : dates({ dateStyle: length }).format(toTime(value)),
    day: calendarDay,
    time: (value, length = DateLength.short) => dates({ timeStyle: length }).format(toTime(value)),
    dateTime: (value, length = DateLength.medium) =>
      dates({ dateStyle: length, timeStyle: DateLength.short }).format(toTime(value)),
    relative(value, relativeOptions = {}) {
      const diff = toTime(value) - toTime(relativeOptions.now ?? Date.now())
      const [unit, size] = units.find(([, length]) => Math.abs(diff) >= length) ?? ["second", second]
      return relatives(relativeOptions.numeric ?? RelativeNumeric.auto).format(Math.round(diff / size), unit)
    },
    number: (value, given = {}) => numbers(given).format(value),
    currency(value: number, ...said: [first?: string | CurrencyOptions | null, look?: CurrencyOptions]) {
      const [first, lookBeside] = said
      // Spec: a currency passed as `undefined` is a record's that says none; only one left out is the app's.
      const look = isString(first) || first === null ? undefined : first
      const leftOut = said.length === 0 || look !== undefined
      const currency = leftOut ? (options.currency ?? appMoney()?.currency) : first
      const given = look ?? lookBeside ?? {}
      const { minorUnits = appMoney()?.units === MoneyUnits.minor, ...shown } = given
      if (!isString(currency) || currency === "")
        return unknownAmount(
          numbers(shown).format(value),
          minorUnits,
          isString(locale) ? definedLocales()?.get(locale) : locale,
        )
      if (!minorUnits) return numbers({ ...shown, style: "currency", currency }).format(value)
      const digits = currencyDigits(currency)
      return numbers({
        minimumFractionDigits: shown.maximumFractionDigits === undefined ? digits : 0,
        maximumFractionDigits: digits,
        ...shown,
        style: "currency",
        currency,
      }).format(minorUnitsText(value, currency))
    },
    percent: (value, fractionDigits = 0) =>
      numbers({ style: "percent", maximumFractionDigits: fractionDigits }).format(value),
    fileSize(bytes) {
      let index = 0
      let value = Math.abs(bytes)
      while (value >= 1000 && index < sizeUnits.length - 1) {
        value /= 1000
        index += 1
      }
      const unit = sizeUnits[index]!
      const digits = index === 0 || value >= 100 ? 0 : 1
      return numbers({ style: "unit", unit, unitDisplay: "short", maximumFractionDigits: digits }).format(
        Math.sign(bytes) * value,
      )
    },
    list: (items, join = ListJoin.and) => lists(join).format(items),
    duration(milliseconds, durationOptions = {}) {
      const style = durationOptions.style ?? DurationStyle.narrow
      const parts = durationParts(milliseconds, durationOptions)
      const DurationFormat = durationFormatConstructor()
      const someUnit = parts.some(([, amount]) => amount > 0)
      if (DurationFormat && someUnit) {
        const record: DurationRecord = {}
        for (const [, amount, key] of parts) record[key] = amount
        return durationFormat(DurationFormat, code, style).format(record)
      }
      const written = parts.map(([unit, amount]) => numbers({ style: "unit", unit, unitDisplay: style }).format(amount))
      return unitLists(style).format(written)
    },
  }
}
