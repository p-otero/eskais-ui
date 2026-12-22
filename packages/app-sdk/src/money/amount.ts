import { appMoney } from "./app-money.ts"
import { assumeType } from "../core/assume.ts"
import { isFunction, isNumber, isRecord } from "../core/guards.ts"
import { amountsEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import type { Locale } from "../i18n/locale.ts"

type Values = Record<string, unknown>

/**
 * The currency money is in: an ISO 4217 code (`USD`) or a function of the record, for rows in different currencies:
 * `(order) => order.currency`. For a line, the second argument is the record it's in. Answering nothing leaves the
 * amount in an unknown currency, which every surface says.
 */
export type Currency<T = Values> = string | ((row: Partial<T>, record: Readonly<Values>) => string | null | undefined)

/** How a column, a field, a filter, a metric or a total says its number is money. */
export type MoneyDef<T = Values> = {
  /** The ISO 4217 code, or a function of the record; the app's (`defineApp({ money })`) by default. */
  currency?: Currency<T>
  /**
   * The value is whole minor units, as many backends store money: 1234 is 12.34 €, and 1234 ¥. People and agents see
   * and type 12.34; the record, the schema, the URL and the request keep 1234. The decimals are the currency's.
   */
  minorUnits?: boolean
}

/** A resolved money value: what `currencyOf`, `shownAmount` and `storedAmount` read. */
export type Amount = {
  readonly currency?: string | ((row: unknown, record?: unknown) => string | undefined) | undefined
  readonly minorUnits?: boolean | undefined
  /** The path its currency is read at, to say which one is missing: `invoice.currency`. */
  readonly currencyField?: string | undefined
}

// Spec: ISO 4217's minor units. `Intl` follows CLDR, which writes some currencies (IQD, RSD) without the decimals the
// standard gives them, so a backend's whole minor units would read wrong through it.
const digitsByCurrency = new Map<string, number>([
  ..."BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX UYI VND VUV XAF XOF XPF".split(" ").map((code) => [code, 0] as const),
  ..."BHD IQD JOD KWD LYD OMR TND".split(" ").map((code) => [code, 3] as const),
  ..."CLF UYW".split(" ").map((code) => [code, 4] as const),
])

/** How many decimals a currency's minor unit has (ISO 4217): 0 for JPY, 3 for BHD, 2 for most and without a code. */
export function currencyDigits(currency?: string): number {
  return digitsByCurrency.get(currency?.toUpperCase() ?? "") ?? 2
}

/** The largest amount, in minor units, whose decimals a JavaScript number still holds exactly. */
export const maxMinorUnits = 1e15

function moved(amount: number, places: number): `${number}` {
  const [digits = "0", exponent = "0"] = String(amount).split("e")
  if (!Number.isFinite(amount)) return `${amount}`
  // Workaround: TypeScript doesn't read `${number}e${number}` as the numeric text it is.
  return assumeType<`${number}`>(`${digits}e${String(Number(exponent) + places)}`)
}

// Spec: a double holds 15 decimal digits; those past them are what arithmetic left (0.1 + 0.2), never something typed.
const withoutDrift = (amount: number) =>
  Number.isInteger(amount) || !Number.isFinite(amount) ? amount : Number(amount.toPrecision(15))

/**
 * 12.34 € as 1234 cents, exactly: 8.2 is 820 and 0.1 + 0.2 is 30. Decimals the currency doesn't have stay, for a check
 * to refuse: 1.005 € is 100.5.
 */
export function toMinorUnits(amount: number, currency?: string): number {
  return Number(moved(withoutDrift(amount), currencyDigits(currency)))
}

/** 1234 cents as 12.34 €. */
export function fromMinorUnits(amount: number, currency?: string): number {
  return Number(moved(amount, -currencyDigits(currency)))
}

/** Minor units as the decimal text `Intl.NumberFormat` prints without rounding through a number: `"1234e-2"`. */
export function minorUnitsText(amount: number, currency?: string): `${number}` {
  return moved(amount, -currencyDigits(currency))
}

/** The currency of an amount in `row`, a line of `record` or the record itself. */
export function currencyOf({ currency }: Amount, row?: unknown, record: unknown = row): string | undefined {
  return isFunction(currency) ? currency(row, record) : currency
}

/**
 * Whether an amount's currency is in the record and the record doesn't say it: a part of it, or a related record that
 * can't be read. Nothing stands in for it, neither the app's currency nor the locale's.
 */
export function isCurrencyUnknown(amount: Amount, row?: unknown, record?: unknown): boolean {
  return isFunction(amount.currency) && currencyOf(amount, row, record) === undefined
}

/**
 * A stored value as people see it: 1234 as 12.34 for an amount in minor units, any other as it is. In an unknown
 * currency its decimals are unknown too, so it's the stored number, in words that say so.
 */
export function shownAmount(amount: Amount, value: unknown, row?: unknown, record?: unknown): unknown {
  if (amount.minorUnits === true && isNumber(value) && isCurrencyUnknown(amount, row, record))
    return unknownAmount(value, true)
  return typedAmount(amount, value, row, record)
}

/**
 * `storedAmount` the other way round: what was typed. Until its currency is known, both count two decimals, and
 * `amountsSchema` refuses to send it.
 */
export function typedAmount(amount: Amount, value: unknown, row?: unknown, record?: unknown): unknown {
  return amount.minorUnits === true && isNumber(value) ? fromMinorUnits(value, currencyOf(amount, row, record)) : value
}

/** A value as people type it, as it's stored: 12.34 as 1234 for an amount in minor units, any other as it is. */
export function storedAmount(amount: Amount, value: unknown, row?: unknown, record?: unknown): unknown {
  return amount.minorUnits === true && isNumber(value) ? toMinorUnits(value, currencyOf(amount, row, record)) : value
}

/** A number whose currency the record doesn't say, in words: a stored one in minor units says that it is. */
export function unknownAmount(value: number | string, minorUnits: boolean, locale?: Locale): string {
  return ownText(amountsEn, minorUnits ? "unknownMinorUnits" : "unknownCurrency", { amount: value }, locale)
}

// Workaround: a function type takes no narrower parameter, a method does, so a definition's own row type fits: its records are what it's asked with.
type AnyCurrency = string | { of(row: unknown, record: Readonly<Values>): string | null | undefined }["of"]

type Declared =
  | {
      readonly currency?: AnyCurrency | undefined
      readonly minorUnits?: boolean | undefined
      readonly currencyField?: string | undefined
    }
  | undefined

const recordOf = (value: unknown): Values => (isRecord(value) ? value : {})

/**
 * The money a column, field, filter or metric declares, the first of `declared` that says each part winning, with the
 * app's currency where none does.
 */
export function resolveMoney(declared: readonly Declared[]): Pick<Amount, "currencyField"> & {
  currency?: string | ((row: unknown, record?: unknown) => string | undefined)
  minorUnits?: true
} {
  const everywhere = appMoney()?.currency
  const own = declared.find((entry) => entry?.currency !== undefined)
  const currency = own?.currency ?? everywhere
  const minorUnits = declared.find((entry) => entry?.minorUnits !== undefined)?.minorUnits === true
  const asked = isFunction(currency)
    ? (row: unknown, record: unknown = row) => currency(recordOf(row), recordOf(record)) ?? undefined
    : currency
  return {
    ...(asked === undefined ? {} : { currency: asked }),
    ...(minorUnits ? { minorUnits } : {}),
    ...(own?.currencyField === undefined ? {} : { currencyField: own.currencyField }),
  }
}

/** Whether a declaration says its value is money, so it needs no `as: currency`. */
export function declaresMoney(def: Declared): boolean {
  return def?.minorUnits === true || def?.currency !== undefined
}
