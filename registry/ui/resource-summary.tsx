"use client"

import type { ResolvedColumn, Resource } from "@eskais/app-sdk"
import { useResourceLayer } from "@eskais/app-sdk/react"
import type { ReactNode } from "react"

import { renderCell, type CellOptions } from "@/components/ui/resource-cell"
import { permitted } from "@/components/ui/resource-kit"
import { SkeletonLine } from "@/components/ui/skeleton"
import { Stat, StatGroup, StatGroupNarrow, StatLabel, StatValue } from "@/components/ui/stat"
import { isRecord } from "@/lib/narrow"
import type { PageResult } from "@/lib/page-source"
import { cn } from "@/lib/utils"

type Figure = { key: string; label: string; value: ReactNode }

function figureOf<T>(column: ResolvedColumn<T>, field: string, summary: object, options: CellOptions): ReactNode {
  const {
    cell: _cell,
    value: _value,
    relation: _relation,
    relationPath: _path,
    named: _named,
    link: _link,
    display,
    ...format
  } = column
  // Spec: a total has no row, so a `display` that reads one leaves the figure in the column's own format.
  const shown = display === undefined ? {} : { display: (value: unknown) => display(value, undefined) }
  return renderCell<object>({ ...format, ...shown, key: field }, summary, options)
}

/** The last row of a resource's table, by column: the `totals` of its `summary`. `undefined` without any. */
function resourceTotals<T, Id, F>(
  resource: Resource<T, Id, F>,
  columns: readonly ResolvedColumn<T>[],
  options: CellOptions,
): ((page: PageResult<T> | undefined) => Readonly<Record<string, ReactNode>> | undefined) | undefined {
  const totals = resource.summary({ session: options.reader.session ?? undefined })?.totals ?? {}
  const shown = columns.filter((column) => totals[column.key] !== undefined)
  if (shown.length === 0) return undefined
  return (page) => {
    if (page === undefined)
      return Object.fromEntries(shown.map(({ key }) => [key, <SkeletonLine key={key} className="ms-auto max-w-20" />]))
    const { summary } = page
    if (!isRecord(summary)) return undefined
    return Object.fromEntries(
      shown.map((column) => [column.key, figureOf(column, totals[column.key] ?? "", summary, options)]),
    )
  }
}

type ResourceSummaryProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** The page's `summary`, from `useResourceList` or a table's `summary`. */
  summary: unknown
  /** Keeps its place while the first page loads. */
  loading?: boolean
  /** Also shows the figures its `totals` put under a table's columns, for a list that has none. Default false. */
  totals?: boolean
  className?: string
}

/**
 * What a resource's list says over every row that matches, as its `summary` declares it: the sentence and the figures.
 * Nothing without them.
 */
function ResourceSummary<T, Id, F>({
  resource: resourceProp,
  summary,
  loading = false,
  totals = false,
  className,
}: ResourceSummaryProps<T, Id, F>) {
  const { resource, labels, localeCode, locale, session } = useResourceLayer(resourceProp)
  const words = resource.summary({ session })
  if (words === undefined || (!loading && !isRecord(summary))) return null
  const record = isRecord(summary) ? summary : {}
  const options = { labels, reader: { session, locale }, locale: localeCode }
  const waiting = <SkeletonLine className="max-w-24" />
  const under = totals
    ? permitted(resource.columns(), session).filter((column) => words.totals[column.key] !== undefined)
    : []
  const figures: Figure[] = [
    ...words.stats.map((stat) => ({
      key: stat.key,
      label: stat.label,
      value: loading ? waiting : renderCell(stat, record, options),
    })),
    ...under.map((column) => ({
      key: `$${column.key}`,
      label: column.label,
      value: loading ? waiting : figureOf(column, words.totals[column.key] ?? "", record, options),
    })),
  ]
  const line = words.line(record)
  if (figures.length === 0 && line === undefined) return null
  return (
    <div
      data-slot="resource-summary"
      aria-busy={loading || undefined}
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      {line === undefined ? null : (
        <div data-slot="resource-summary-line" className="text-body-sm text-muted-foreground tabular-nums">
          {loading ? <SkeletonLine className="max-w-60" /> : line}
        </div>
      )}
      {figures.length === 0 ? null : (
        <StatGroup narrow={StatGroupNarrow.rows} className="gap-items">
          {figures.map((figure) => (
            <Stat key={figure.key}>
              <StatLabel>{figure.label}</StatLabel>
              <StatValue className="text-display-sm">{figure.value}</StatValue>
            </Stat>
          ))}
        </StatGroup>
      )}
    </div>
  )
}

export { ResourceSummary, resourceTotals }
export type { ResourceSummaryProps }
