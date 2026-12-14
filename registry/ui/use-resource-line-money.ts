"use client"

import {
  currencyOf,
  linesTotalText,
  resolveMoney,
  storedAmount,
  type Amount,
  type Formatter,
  type LinesTotal,
} from "@eskais/app-sdk"
import { useWatch } from "react-hook-form"

import { useFormInstance } from "@/components/ui/form"
import type { Column, Line } from "@/components/ui/resource-line-cell"
import { isRecord } from "@/lib/narrow"

const totalKey = "#total"

// Spec: the last code is an empty line's, for a total of no lines: a line that isn't there is at -1.
type Codes = readonly (string | undefined)[]

const over = (values: unknown, record: unknown): Line => ({
  ...(isRecord(record) ? record : {}),
  ...(isRecord(values) ? values : {}),
})

function linesAt(values: unknown, name: string): unknown[] {
  const list = name.split(".").reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), values)
  return Array.isArray(list) ? list : []
}

type LineMoneyOptions = {
  name: string
  columns: readonly Column[]
  total: LinesTotal | undefined
  /** The saved record under the form's values. */
  record: unknown
  fmt: Formatter
}

function moneyOfTotal(columns: readonly Column[], total: LinesTotal | undefined) {
  if (total === undefined || total.currency !== undefined || total.minorUnits !== undefined) return undefined
  return columns.find((column) => column.minorUnits === true)
}

/**
 * The currencies of a form's lines, read from each line and from the record they're in, and the total in words. Only a
 * currency that changes renders the lines again.
 */
function useLineMoney({ name, columns, total, record, fmt }: LineMoneyOptions) {
  const form = useFormInstance()
  const declared = total?.currency
  const ownTotal = typeof declared === "function" ? resolveMoney([{ currency: declared }], undefined) : undefined
  const asking = new Map<string, Amount>([
    ...columns.flatMap((column) => (typeof column.currency === "function" ? [[column.key, column] as const] : [])),
    ...(ownTotal ? [[totalKey, ownTotal] as const] : []),
  ])
  const codesOf = (all: unknown, amount: Amount): Codes => {
    const base = over(all, record)
    return [...linesAt(all, name), {}].map((line) => currencyOf(amount, line, base))
  }
  const codes: Readonly<Record<string, Codes>> = useWatch({
    control: form.control,
    compute: (all: unknown) =>
      Object.fromEntries([...asking].map(([key, amount]): [string, Codes] => [key, codesOf(all, amount)])),
  })
  const currencyAt = (column: Column, index: number) =>
    typeof column.currency === "function" ? codes[column.key]?.at(index) : column.currency
  return {
    currencyAt,
    /** An agent's line, its amounts as the form stores them. */
    stored(line: Line): Line {
      const base = over(form.getValues(), record)
      return Object.fromEntries(
        Object.entries(line).map(([key, value]) => {
          const column = columns.find((entry) => entry.key === key)
          return [key, column ? storedAmount(column, value, line, base) : value]
        }),
      )
    },
    totalText(lines: readonly unknown[]) {
      if (!total) return undefined
      const price = moneyOfTotal(columns, total)
      const rows = lines.map((line): Line => (isRecord(line) ? line : {}))
      const at = (line: Line) => rows.indexOf(line)
      const currency = price
        ? (line: Line) => currencyAt(price, at(line))
        : ownTotal
          ? (line: Line) => codes[totalKey]?.at(at(line))
          : undefined
      const money = { ...(currency ? { currency } : {}), ...(price ? { minorUnits: true } : {}) }
      return linesTotalText(rows, { ...total, ...money }, { fields: columns, fmt })
    },
  }
}

export { useLineMoney }
