import { amountText } from "../money/amount-text.ts"
import { currencyOf, resolveMoney, type Amount, type MoneyDef } from "../money/amount.ts"
import type { Formatter } from "../i18n/fmt.ts"

/** How a record's lines are drawn: rows of one table, or one labelled group of fields per line ("Line 1"). */
export const LinesLayout = { table: "table", groups: "groups" } as const
export type LinesLayout = (typeof LinesLayout)[keyof typeof LinesLayout]

/**
 * A running total under a list of lines: each line's amount, summed, as money with a `currency`. Where the lines hold
 * amounts in minor units the total does too, in their currency; `minorUnits: false` says it counts something else.
 */
export type LinesTotal = MoneyDef & {
  amount: (line: Readonly<Record<string, unknown>>) => number
}

type LinesMoney = {
  /** The lines' fields, for the money the total doesn't declare. */
  fields?: readonly Amount[] | undefined
  /** The record they're in, for a currency read from it. */
  record?: unknown
  /** The lines are a form's: an amount in an unknown currency reads as it was typed. */
  typed?: boolean
  fmt: Formatter
}

/** A total under its lines as text; lines in different currencies give one sum each: "€12.00 and $5.00". */
export function linesTotalText(
  lines: readonly Readonly<Record<string, unknown>>[],
  total: LinesTotal,
  { fields = [], record, typed = false, fmt }: LinesMoney,
): string {
  const price = total.minorUnits === undefined ? fields.find((field) => field.minorUnits === true) : undefined
  const { currency, minorUnits } = resolveMoney([total, price])
  if (currency === undefined) return amountText(fmt, { minorUnits, kind: "number" }, linesTotal(lines, total.amount))
  const money = { currency, minorUnits }
  const groups = new Map<string | undefined, Readonly<Record<string, unknown>>[]>()
  for (const line of lines) {
    const code = currencyOf(money, line, record)
    groups.set(code, [...(groups.get(code) ?? []), line])
  }
  if (groups.size === 0) groups.set(currencyOf(money, {}, record), [])
  const sums = [...groups].map(([code, own]) => {
    const sum = linesTotal(own, total.amount)
    // Spec: a sum of zero is zero in any currency.
    if (code === undefined && sum === 0) return amountText(fmt, { minorUnits, kind: "number" }, 0)
    return amountText(fmt, { currency: () => code, minorUnits, typed }, sum)
  })
  return fmt.list(sums)
}

/** A copy with the item at `from` moved to `to`; out-of-range indexes return the list unchanged. */
export function moveItem<Item>(list: readonly Item[], from: number, to: number): Item[] {
  const copy = [...list]
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length || from === to) return copy
  const [moved] = copy.splice(from, 1)
  if (moved !== undefined) copy.splice(to, 0, moved)
  return copy
}

/** Lines whose amount isn't a finite number count as 0, so a half-typed line doesn't blank the total. */
export function linesTotal<Line>(lines: readonly Line[], amount: (line: Line) => number): number {
  return lines.reduce((sum, line) => {
    const value = amount(line)
    return Number.isFinite(value) ? sum + value : sum
  }, 0)
}

/** `quantity × unitCost`, read as numbers from any line. */
export function quantityTimes(price: string, quantity = "quantity") {
  return (line: Readonly<Record<string, unknown>>): number => Number(line[quantity] ?? 0) * Number(line[price] ?? 0)
}
