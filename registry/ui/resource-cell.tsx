"use client"

import { ColumnKind, type ResolvedColumn } from "@eskais/app-sdk"
import { hiddenNamesOf, relatedIdOf, relatedTitleOf, valueAt, type RelatedReader } from "@eskais/app-sdk/blocks"
import { isValidElement, type ReactNode } from "react"

import { numberText, textOf, type CellOptions } from "@/components/ui/field-format"
import { cellOf } from "@/components/ui/field-parts"
import { Link } from "@/components/ui/link"
import { isRecord } from "@/lib/narrow"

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

/** The column's value in `row`: its own `value` for a computed one, else the field at its key. */
function columnValue<T>(column: Pick<ResolvedColumn<T>, "key" | "value">, row: T): unknown {
  return column.value === undefined ? valueAt(row, column.key) : column.value(row)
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

const isEmpty = (value: unknown) => value === undefined || value === null || value === ""

// Spec: these cells format the value themselves, so a `display` goes in their place rather than through them.
const formatted: ReadonlySet<ColumnKind> = new Set([
  ColumnKind.number,
  ColumnKind.currency,
  ColumnKind.date,
  ColumnKind.datetime,
  ColumnKind.relativeTime,
  ColumnKind.boolean,
])

const noRow: Readonly<Record<string, unknown>> = {}

function cellContent<T>(column: ResolvedColumn<T>, row: T, options: CellOptions): ReactNode {
  const empty = <span className="text-muted-foreground">{column.empty ?? options.labels.notSet}</span>
  if (column.cell) {
    const own = column.cell(row)
    if (column.empty !== undefined && (own === undefined || own === null || own === "")) return empty
    return isNode(own) ? own : textOf(own, options.locale)
  }
  const value = columnValue(column, row)
  const displayed = column.display?.(value, row)
  // Spec: a relation whose record isn't read yet still has its id in the row, which its cell shows.
  const isRelation = column.relation !== undefined && column.relationPath === undefined
  if (isEmpty(value) && isEmpty(displayed) && !isRelation) return empty
  const hidden = isRelation ? undefined : hiddenNamesOf(column, row, options.reader)
  if (hidden !== undefined) return hidden.join(", ")
  const text =
    displayed ??
    column.options?.find((option) => option.value === value)?.label ??
    (typeof value === "string" ? value : undefined)
  if (displayed !== undefined && formatted.has(column.kind)) return displayed
  const Cell = cellOf(column.ui)
  if (Cell === undefined) return text ?? textOf(value, options.locale)
  return (
    <Cell
      value={value}
      row={isRecord(row) ? row : noRow}
      text={text ?? (isRelation ? "" : textOf(value, options.locale))}
      column={column}
      options={options}
    />
  )
}

/** A cell as text for `reader`'s CSV file: a related record's title (or titles), or the value, as the table formats it. */
function exportText<T>(column: ResolvedColumn<T>, row: T, locale: string | undefined, reader: RelatedReader) {
  const hidden = hiddenNamesOf(column, row, reader)
  if (hidden !== undefined) return hidden.join(", ")
  if (column.relation && column.relationPath === undefined) {
    const { relation } = column
    const shown = valueAt(row, relation.name)
    if (Array.isArray(shown) && shown.every(isRecord))
      return shown.map((record) => relatedTitleOf(relation, record, reader)).join(", ")
    return isRecord(shown) ? relatedTitleOf(relation, shown, reader) : textOf(relatedIdOf(relation, row), locale)
  }
  const value = columnValue(column, row)
  const displayed = column.display?.(value, row)
  if (displayed !== undefined) return displayed
  if (column.minorUnits === true && typeof value === "number")
    return numberText({ ...column, kind: ColumnKind.number }, value, row, { locale })
  return textOf(value, locale)
}

export { columnValue, exportText, renderCell }
export type { CellOptions }
