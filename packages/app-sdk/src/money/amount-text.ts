import { ColumnKind } from "../core/constants.ts"
import type { Formatter } from "../i18n/fmt.ts"
import { definedLocales } from "../i18n/current-locale.ts"
import { currencyDigits, currencyOf, fromMinorUnits, isCurrencyUnknown, unknownAmount, type Amount } from "./amount.ts"

type AmountFormatter = { currency: Formatter["currency"]; number: Formatter["number"]; locale?: string }

type AmountKind = {
  readonly kind?: string | undefined
  /** A form or a file holds it: until its currency is known it reads as it was typed, "12.34, unknown currency". */
  readonly typed?: boolean
}

const wordsOf = ({ locale }: AmountFormatter) => (locale === undefined ? undefined : definedLocales()?.get(locale))

/**
 * A stored number as text: money in its currency, read from `row` and `record` where it's a function, and a plain
 * number for one of kind `number`. An amount in minor units prints every decimal its currency has. One whose currency
 * the record doesn't say is its stored number and says so: "1,234 in minor units, unknown currency".
 */
export function amountText(
  fmt: AmountFormatter,
  amount: Amount & AmountKind,
  value: number,
  row?: unknown,
  record?: unknown,
): string {
  const currency = currencyOf(amount, row, record)
  const minorUnits = amount.minorUnits === true
  if (amount.typed === true && isCurrencyUnknown(amount, row, record))
    return unknownAmount(amountText(fmt, { minorUnits, kind: ColumnKind.number }, value), false, wordsOf(fmt))
  if ((minorUnits || amount.kind !== ColumnKind.number) && isCurrencyUnknown(amount, row, record))
    return unknownAmount(fmt.number(value), minorUnits, wordsOf(fmt))
  if (amount.kind !== ColumnKind.number && currency !== undefined) return fmt.currency(value, currency, { minorUnits })
  if (!minorUnits) return fmt.number(value)
  const digits = currencyDigits(currency)
  return fmt.number(fromMinorUnits(value, currency), { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
