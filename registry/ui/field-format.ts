import {
  amountText,
  ColumnKind,
  currencyOf,
  format,
  type AnyResource,
  type DataLabels,
  type ResolvedColumn,
} from "@eskais/app-sdk"
import { currencyDigits, isCurrencyUnknown, minorUnitsText, type RelatedReader } from "@eskais/app-sdk/blocks"

type RelationLink = (path: string) => { href: string; follow: () => void }

type CellOptions = {
  labels: DataLabels
  /** Who reads it: a related record's name they may not see says it's hidden. */
  reader: RelatedReader
  locale?: string | undefined
  currency?: string | undefined
  /** For a line's cells: the record the line is in, which may hold its currency. */
  parent?: unknown
  now?: number
  /** A related record's page, from the DataLayer's router (`useRelationLink`). */
  link?: RelationLink | undefined
  /** Whether the session may read a related resource; the cell shows its id otherwise. */
  canRead?: ((target: AnyResource) => boolean) | undefined
  /** The row's own page, for a column with `link` (`useRecordLink`). */
  record?: ((row: unknown) => { href: string; follow: () => void } | undefined) | undefined
}

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

function numberFormat(locale: string | undefined, options: Intl.NumberFormatOptions) {
  const key = `n|${locale ?? ""}|${JSON.stringify(options)}`
  let made = formats.get(key)
  if (!(made instanceof Intl.NumberFormat)) {
    made = new Intl.NumberFormat(locale, options)
    formats.set(key, made)
  }
  return made
}

function dateFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions) {
  const key = `d|${locale ?? ""}|${JSON.stringify(options)}`
  let made = formats.get(key)
  if (!(made instanceof Intl.DateTimeFormat)) {
    made = new Intl.DateTimeFormat(locale, options)
    formats.set(key, made)
  }
  return made
}

function textOf(value: unknown, locale?: string): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number") return numberFormat(locale, {}).format(value)
  if (typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map((entry) => textOf(entry, locale)).join(", ")
  if (value instanceof Date) return dateFormat(locale, { dateStyle: "medium" }).format(value)
  return JSON.stringify(value)
}

function dateOf(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

type NumberColumn = Pick<ResolvedColumn<unknown>, "kind" | "currency" | "minorUnits">

/**
 * A stored number as people read it: money in its row's currency, an amount in minor units with its decimals. One whose
 * row doesn't say its currency says so instead.
 */
function numberText(
  column: NumberColumn,
  value: number,
  row: unknown,
  { locale, currency, parent = row }: Pick<CellOptions, "locale" | "currency" | "parent">,
) {
  if (isCurrencyUnknown(column, row, parent)) return amountText(format(locale ?? "en"), column, value, row, parent)
  const code = currencyOf(column, row, parent) ?? currency
  const isMoney = column.kind === ColumnKind.currency && code !== undefined
  const style = isMoney ? ({ style: "currency", currency: code } as const) : {}
  if (column.minorUnits !== true) return numberFormat(locale, style).format(value)
  const digits = currencyDigits(code)
  return numberFormat(locale, { ...style, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    minorUnitsText(value, code),
  )
}

export { dateFormat, dateOf, numberFormat, numberText, textOf }
export type { CellOptions, RelationLink }
