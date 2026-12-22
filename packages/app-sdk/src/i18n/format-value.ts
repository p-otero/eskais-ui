import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"

export const DateLength = { short: "short", medium: "medium", long: "long", full: "full" } as const
export type DateLength = (typeof DateLength)[keyof typeof DateLength]

export const isNumberFormat = (value: unknown): value is Intl.NumberFormat => value instanceof Intl.NumberFormat
export const isDateFormat = (value: unknown): value is Intl.DateTimeFormat => value instanceof Intl.DateTimeFormat

const intl = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules>()

export function cached<Format extends Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules>(
  key: string,
  make: () => Format,
  is: (value: unknown) => value is Format,
): Format {
  const known = intl.get(key)
  if (is(known)) return known
  const made = make()
  intl.set(key, made)
  return made
}

export const DateKind = { date: "date", time: "time" } as const
export type DateKind = (typeof DateKind)[keyof typeof DateKind]

const NumberStyle = { integer: "integer", percent: "percent" } as const
const dateLengths = valuesOf(DateLength)

export function numberFormat(code: string, style: string): Intl.NumberFormat {
  const options: Intl.NumberFormatOptions =
    style === NumberStyle.integer
      ? { maximumFractionDigits: 0 }
      : style === NumberStyle.percent
        ? { style: NumberStyle.percent }
        : {}
  return cached(`n|${code}|${style}`, () => new Intl.NumberFormat(code, options), isNumberFormat)
}

export function dateFormat(
  code: string,
  kind: DateKind,
  style: string,
  timeZone: string | undefined,
): Intl.DateTimeFormat {
  const chosen: DateLength = isOneOf(dateLengths, style) ? style : DateLength.medium
  const options: Intl.DateTimeFormatOptions = kind === DateKind.date ? { dateStyle: chosen } : { timeStyle: chosen }
  return cached(
    `${kind}|${code}|${chosen}|${timeZone ?? ""}`,
    () => new Intl.DateTimeFormat(code, timeZone === undefined ? options : { ...options, timeZone }),
    isDateFormat,
  )
}

export type Where = { code: string; timeZone: string | undefined }

/** A message's argument as it shows with no format named: numbers and dates in the language, nothing for none. */
export function plain(value: unknown, where: Where): string {
  const { code } = where
  if (isNumber(value)) return numberFormat(code, "").format(value)
  if (value instanceof Date) return dateFormat(code, DateKind.date, DateLength.medium, where.timeZone).format(value)
  if (value === undefined || value === null) return ""
  if (isString(value)) return value
  if (isRecord(value) || Array.isArray(value)) return JSON.stringify(value)
  return String(value)
}
