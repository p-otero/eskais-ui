"use client"

import {
  ColumnKind,
  currencyDigits,
  currencyOf,
  FieldKind,
  minorUnitsText,
  valueAt,
  type AnyResource,
  type DataLabels,
  type ResolvedColumn,
} from "@eskais/app-sdk"
import { isValidElement, type ReactNode } from "react"

import { stringOf } from "@/lib/narrow"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Link } from "@/components/ui/link"
import { RelativeTime } from "@/components/ui/relative-time"
import { renderRelation, type RelationLink } from "@/components/ui/resource-relation-cell"
import { StatusPill } from "@/components/ui/status-pill"
import { toneOf } from "@/components/ui/resource-kit"

type CellOptions = {
  labels: DataLabels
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

const pad = (part: number) => String(part).padStart(2, "0")

const isoDuration = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/u

/** Whole seconds, or an ISO 8601 duration (`PT1H30M`), as `1:30:00`. */
function durationText(value: unknown): string | undefined {
  let seconds: number | undefined
  if (typeof value === "number" && Number.isFinite(value)) seconds = Math.round(value)
  else if (typeof value === "string") {
    const match = isoDuration.exec(value)
    if (match)
      seconds =
        Number(match[1] ?? 0) * 86_400 +
        Number(match[2] ?? 0) * 3600 +
        Number(match[3] ?? 0) * 60 +
        Math.round(Number(match[4] ?? 0))
  }
  if (seconds === undefined) return undefined
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  return hours > 0 ? `${String(hours)}:${pad(minutes)}:${pad(rest)}` : `${String(minutes)}:${pad(rest)}`
}

function fileOf(value: unknown): { url: string | undefined; name: string } | undefined {
  if (typeof value === "string")
    return {
      url: value,
      name: decodeURIComponent(value.split(/[/?#]/u).findLast(Boolean) ?? value),
    }
  if (typeof File !== "undefined" && value instanceof File) return { url: undefined, name: value.name }
  if (typeof value === "object" && value !== null) {
    const url =
      "url" in value && typeof value.url === "string"
        ? value.url
        : "src" in value && typeof value.src === "string"
          ? value.src
          : undefined
    const name = "name" in value && typeof value.name === "string" ? value.name : undefined
    if (url !== undefined || name !== undefined) return { url, name: name ?? fileOf(url)?.name ?? "" }
  }
  return undefined
}

function byField(field: FieldKind | undefined, value: unknown, label: string): ReactNode {
  switch (field) {
    case FieldKind.color:
      return typeof value === "string" ? (
        <span data-slot="resource-cell-color" className="inline-flex items-center gap-inline">
          <span aria-hidden className="size-3.5 shrink-0 rounded-full border" style={{ background: value }} />
          <span className="font-mono">{value}</span>
        </span>
      ) : undefined
    case FieldKind.duration:
      return durationText(value) ?? label
    case FieldKind.password:
      return "••••••"
    case FieldKind.image: {
      const file = fileOf(value)
      return file?.url === undefined ? (
        file?.name
      ) : (
        <img
          data-slot="resource-cell-image"
          src={file.url}
          alt={file.name}
          width={32}
          height={32}
          className="size-8 rounded-control object-cover"
        />
      )
    }
    case FieldKind.file: {
      const file = fileOf(value)
      return file?.url === undefined ? (
        file?.name
      ) : (
        <Link href={file.url} fast={false} download={file.name}>
          {file.name}
        </Link>
      )
    }
    case FieldKind.markdown:
    case FieldKind.textarea:
      return <span className="whitespace-pre-line">{label}</span>
    default:
      return undefined
  }
}

function renderCell<T>(column: ResolvedColumn<T>, row: T, options: CellOptions): ReactNode {
  const content = cellContent(column, row, options)
  const to = column.link === true ? options.record?.(row) : undefined
  if (!to) return content
  return (
    <Link
      href={to.href}
      data-slot="resource-record-link"
      variant="nav"
      className="font-medium text-foreground"
      onNavigate={() => {
        to.follow()
      }}
    >
      {content}
    </Link>
  )
}

function numberText<T>(
  column: ResolvedColumn<T>,
  value: number,
  row: unknown,
  { locale, currency, parent = row }: Pick<CellOptions, "locale" | "currency" | "parent">,
) {
  const code = currencyOf(column, row, parent) ?? currency ?? "EUR"
  const style = column.kind === ColumnKind.currency ? ({ style: "currency", currency: code } as const) : {}
  if (column.minorUnits !== true) return numberFormat(locale, style).format(value)
  const digits = currencyDigits(code)
  return numberFormat(locale, { ...style, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
    minorUnitsText(value, code),
  )
}

function cellContent<T>(column: ResolvedColumn<T>, row: T, options: CellOptions): ReactNode {
  const empty = <span className="text-muted-foreground">{column.empty ?? options.labels.notSet}</span>
  if (column.cell) {
    const own = column.cell(row)
    if (column.empty !== undefined && (own === undefined || own === null || own === "")) return empty
    return isNode(own) ? own : textOf(own, options.locale)
  }
  if (column.relation && column.relationPath === undefined)
    return renderRelation(column.relation, row, {
      labels: column.empty === undefined ? options.labels : { ...options.labels, notSet: column.empty },
      columnLabel: column.label,
      link: column.link === false ? undefined : options.link,
      readable: options.canRead?.(column.relation.target()) ?? true,
    })
  const value = valueAt(row, column.key)
  if (value === undefined || value === null || value === "") return empty
  const label = column.options?.find((option) => option.value === value)?.label ?? textOf(value, options.locale)
  switch (column.kind) {
    case ColumnKind.status:
      return <StatusPill tone={toneOf(column.tones?.[stringOf(value)])}>{label}</StatusPill>
    case ColumnKind.badge:
      return <Badge tone={column.tones ? toneOf(column.tones[stringOf(value)]) : undefined}>{label}</Badge>
    case ColumnKind.boolean:
      return value === true ? options.labels.yes : options.labels.no
    case ColumnKind.currency:
    case ColumnKind.number:
      return typeof value === "number" ? numberText(column, value, row, options) : label
    case ColumnKind.date: {
      const date = dateOf(value)
      return date
        ? dateFormat(options.locale, {
            dateStyle: "medium",
            timeZone: "UTC",
          }).format(date)
        : label
    }
    case ColumnKind.datetime: {
      const date = dateOf(value)
      return date
        ? dateFormat(options.locale, {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(date)
        : label
    }
    case ColumnKind.relativeTime: {
      const date = dateOf(value)
      return date ? <RelativeTime value={date} now={options.now} locale={options.locale} formatStyle="short" /> : label
    }
    case ColumnKind.avatar: {
      const file = fileOf(value)
      return (
        <Avatar size="sm">
          {file?.url === undefined ? null : <AvatarImage src={file.url} alt="" />}
          <AvatarFallback>{file?.url === undefined ? label.slice(0, 1).toLocaleUpperCase() : null}</AvatarFallback>
        </Avatar>
      )
    }
    case ColumnKind.link: {
      const file = fileOf(value)
      return file?.url === undefined ? label : <Link href={file.url}>{label}</Link>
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
      return byField(column.field, value, label) ?? label
  }
}

/** A cell as text for a CSV file: a related record's title (or titles), or the value, as the table formats it. */
function exportText<T>(column: ResolvedColumn<T>, row: T, locale: string | undefined) {
  if (column.relation && column.relationPath === undefined) {
    const target = column.relation.target()
    const shown = valueAt(row, column.relation.name)
    if (Array.isArray(shown)) return shown.map((record: unknown) => target.title(record)).join(", ")
    if (shown !== undefined && shown !== null) return target.title(shown)
    return textOf(valueAt(row, column.relation.key), locale)
  }
  const value = valueAt(row, column.key)
  if (column.minorUnits === true && typeof value === "number")
    return numberText({ ...column, kind: ColumnKind.number }, value, row, { locale })
  return textOf(value, locale)
}

export { durationText, exportText, renderCell, textOf }
export type { CellOptions }
