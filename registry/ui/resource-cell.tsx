"use client"

import { ColumnKind, valueAt, type DataLabels, type ResolvedColumn } from "@eskais/app-sdk"
import { isValidElement, type ReactNode } from "react"

import { Badge } from "@/components/ui/badge"
import { RelativeTime } from "@/components/ui/relative-time"
import { StatusPill } from "@/components/ui/status-pill"
import { toneOf } from "@/components/ui/resource-kit"

type CellOptions = { labels: DataLabels; locale?: string | undefined; currency?: string | undefined; now?: number }

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()

function numberFormat(locale: string | undefined, options: Intl.NumberFormatOptions) {
  const key = `n|${locale ?? ""}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!(format instanceof Intl.NumberFormat)) {
    format = new Intl.NumberFormat(locale, options)
    formats.set(key, format)
  }
  return format
}

function dateFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions) {
  const key = `d|${locale ?? ""}|${JSON.stringify(options)}`
  let format = formats.get(key)
  if (!(format instanceof Intl.DateTimeFormat)) {
    format = new Intl.DateTimeFormat(locale, options)
    formats.set(key, format)
  }
  return format
}

/** A value as text: strings stay, numbers and dates in the locale, lists joined. */
function textOf(value: unknown, locale?: string): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "string") return value
  if (typeof value === "number") return numberFormat(locale, {}).format(value)
  if (typeof value === "boolean") return String(value)
  if (Array.isArray(value)) return value.map((entry) => textOf(entry, locale)).join(", ")
  if (value instanceof Date) return dateFormat(locale, { dateStyle: "medium" }).format(value)
  return JSON.stringify(value)
}

function isNode(value: unknown): value is ReactNode {
  return (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    isValidElement(value) ||
    (Array.isArray(value) && value.every(isNode))
  )
}

function dateOf(value: unknown): Date | undefined {
  if (value instanceof Date) return value
  if (typeof value !== "string" && typeof value !== "number") return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

/** A row's cell for a resolved column: status pills, badges, dates, money, tags or text. */
function renderCell<T>(column: ResolvedColumn<T>, row: T, options: CellOptions): ReactNode {
  if (column.cell) {
    const own = column.cell(row)
    return isNode(own) ? own : textOf(own, options.locale)
  }
  const value = valueAt(row, column.key)
  if (value === undefined || value === null || value === "")
    return <span className="text-muted-foreground">{options.labels.notSet}</span>
  const label = column.options?.find((option) => option.value === value)?.label ?? textOf(value, options.locale)
  switch (column.kind) {
    case ColumnKind.status:
      return <StatusPill tone={toneOf(column.tones?.[String(value)])}>{label}</StatusPill>
    case ColumnKind.badge:
      return <Badge tone={column.tones ? toneOf(column.tones[String(value)]) : undefined}>{label}</Badge>
    case ColumnKind.boolean:
      return value === true ? options.labels.yes : options.labels.no
    case ColumnKind.currency:
      return typeof value === "number"
        ? numberFormat(options.locale, { style: "currency", currency: options.currency ?? "EUR" }).format(value)
        : label
    case ColumnKind.number:
      return typeof value === "number" ? numberFormat(options.locale, {}).format(value) : label
    case ColumnKind.date: {
      const date = dateOf(value)
      return date ? dateFormat(options.locale, { dateStyle: "medium", timeZone: "UTC" }).format(date) : label
    }
    case ColumnKind.datetime: {
      const date = dateOf(value)
      return date ? dateFormat(options.locale, { dateStyle: "medium", timeStyle: "short" }).format(date) : label
    }
    case ColumnKind.relativeTime: {
      const date = dateOf(value)
      return date ? <RelativeTime value={date} now={options.now} locale={options.locale} formatStyle="short" /> : label
    }
    case ColumnKind.tags:
      return Array.isArray(value) ? (
        <span className="flex flex-wrap gap-inline">
          {value.map((entry) => (
            <Badge key={textOf(entry)} variant="secondary">
              {textOf(entry, options.locale)}
            </Badge>
          ))}
        </span>
      ) : (
        label
      )
    default:
      return label
  }
}

export { renderCell, textOf }
export type { CellOptions }
