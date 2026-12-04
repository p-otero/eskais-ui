import { isNumber, isString } from "../core/guards.ts"
import type { Locale } from "./locale.ts"

/** How much a date shows: Intl's `dateStyle` and `timeStyle` values. */
export const DateLength = { short: "short", medium: "medium", long: "long", full: "full" } as const
export type DateLength = (typeof DateLength)[keyof typeof DateLength]

/** How a list joins: "a, b and c", "a, b or c", or "a, b, c" for units. */
export const ListJoin = { and: "conjunction", or: "disjunction", unit: "unit" } as const
export type ListJoin = (typeof ListJoin)[keyof typeof ListJoin]

/** Whether a relative time may use words: `auto` says "yesterday" and "now", `always` says "1 day ago". */
export const RelativeNumeric = { auto: "auto", always: "always" } as const
export type RelativeNumeric = (typeof RelativeNumeric)[keyof typeof RelativeNumeric]

export type FormatOptions = {
  /**
   * The IANA zone dates and times show in, like `Europe/Madrid`. Default the locale's, else `UTC`: never the
   * runtime's, which differs between the server and the browser.
   */
  timeZone?: string
  /** The ISO 4217 code `currency` uses when it's given none, like `EUR`. */
  currency?: string
}

export type DateInput = Date | number | string

export type RelativeOptions = {
  /** What "now" is, in ms since the epoch or as a date. Default `Date.now()`. */
  now?: DateInput
  /** Default `RelativeNumeric.auto`. */
  numeric?: RelativeNumeric
}

/** Formats values in one language and time zone, the same on the server and in the browser. */
export type Formatter = {
  readonly locale: string
  readonly timeZone: string
  date(value: DateInput, length?: DateLength): string
  time(value: DateInput, length?: DateLength): string
  dateTime(value: DateInput, length?: DateLength): string
  /** "3 minutes ago", "in 2 days", "yesterday": the largest unit that fits. */
  relative(value: DateInput, options?: RelativeOptions): string
  number(value: number, options?: Intl.NumberFormatOptions): string
  currency(value: number, currency?: string, options?: Intl.NumberFormatOptions): string
  /** `0.42` as "42%". */
  percent(value: number, fractionDigits?: number): string
  /** Bytes in the largest unit under 1000 of it: "1.5 MB", "820 kB". */
  fileSize(bytes: number): string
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

const isNumberFormat = (value: unknown): value is Intl.NumberFormat => value instanceof Intl.NumberFormat
const isDateFormat = (value: unknown): value is Intl.DateTimeFormat => value instanceof Intl.DateTimeFormat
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

function json(options: object) {
  return JSON.stringify(options)
}

/**
 * A formatter for `locale` (a BCP 47 code or a `Locale`, whose `timeZone` it takes): dates, times, relative times,
 * numbers, currencies, percents, file sizes and lists, on `Intl`. Formats are cached, so making one is cheap.
 */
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
  const relatives = (numeric: RelativeNumeric) =>
    cached(`r|${code}|${numeric}`, () => new Intl.RelativeTimeFormat(code, { numeric }), isRelativeFormat)
  const lists = (type: ListJoin) => cached(`l|${code}|${type}`, () => new Intl.ListFormat(code, { type }), isListFormat)

  return {
    locale: code,
    timeZone,
    date: (value, length = DateLength.medium) => dates({ dateStyle: length }).format(toTime(value)),
    time: (value, length = DateLength.short) => dates({ timeStyle: length }).format(toTime(value)),
    dateTime: (value, length = DateLength.medium) =>
      dates({ dateStyle: length, timeStyle: DateLength.short }).format(toTime(value)),
    relative(value, relativeOptions = {}) {
      const diff = toTime(value) - toTime(relativeOptions.now ?? Date.now())
      const [unit, size] = units.find(([, length]) => Math.abs(diff) >= length) ?? ["second", second]
      return relatives(relativeOptions.numeric ?? RelativeNumeric.auto).format(Math.round(diff / size), unit)
    },
    number: (value, given = {}) => numbers(given).format(value),
    currency(value, currency = options.currency, given = {}) {
      if (currency === undefined)
        throw new TypeError('fmt.currency needs a currency: fmt.currency(12, "EUR") or format(locale, { currency }).')
      return numbers({ ...given, style: "currency", currency }).format(value)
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
  }
}
