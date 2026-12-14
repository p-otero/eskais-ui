import { ColumnKind } from "../core/constants.ts"
import type { Formatter } from "../i18n/fmt.ts"
import { currencyDigits, currencyOf, fromMinorUnits, type Amount } from "./amount.ts"

type AmountFormatter = { currency: Formatter["currency"]; number: Formatter["number"] }

type AmountKind = { readonly kind?: string | undefined }

/**
 * A stored number as text: money in its currency, read from `row` and `record` where it's a function, and a plain
 * number for one of kind `number`. An amount in minor units prints every decimal its currency has.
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
  if (amount.kind !== ColumnKind.number && currency !== undefined) return fmt.currency(value, currency, { minorUnits })
  if (!minorUnits) return fmt.number(value)
  const digits = currencyDigits(currency)
  return fmt.number(fromMinorUnits(value, currency), { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
