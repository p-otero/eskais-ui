"use client"

import type { VirtualItem } from "@ui-sdk/core"
import { memo, use, useMemo, type CSSProperties } from "react"

import type { DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import type { DocumentRendererProps } from "@/components/ui/document-viewer-renderer"
import type { LoadedDocument } from "@/components/ui/document-viewer-source"
import { DocumentFailed } from "@/components/ui/document-viewer-states"
import { ScrollArea, ScrollAreaCorner, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"
import {
  columnName,
  findInGrid,
  useSheetReports,
  useSheetVirtual,
  type SheetMatch,
} from "@/components/ui/use-document-viewer-sheet"
import { readSheetBook, type SheetBook, type SheetGrid } from "@/lib/sheet-reader"
import { cn, cssVars } from "@/lib/utils"
import { DocumentKind } from "@/components/ui/document-viewer-source"

const books = new WeakMap<LoadedDocument, Promise<SheetBook | Error>>()

function bookOf(document: LoadedDocument) {
  let book = books.get(document)
  if (!book) {
    const format = document.kind === DocumentKind.xlsx || document.kind === DocumentKind.xls ? document.kind : "csv"
    book = readSheetBook(document.bytes, format).catch((error: unknown) =>
      error instanceof Error ? error : new Error(String(error)),
    )
    books.set(document, book)
  }
  return book
}

const numeric = /^[-+(]?[$€£¥]?\s?\d[\d.,\s]*%?\)?$/u

type RowProps = {
  index: number
  cells: readonly string[]
  columns: readonly VirtualItem[]
  top: number
  /** The columns of this row that match the search, and the current one. */
  matched: ReadonlySet<number> | undefined
  current: number | undefined
}

// Perf: a row renders again only when the columns in view, its matches or its place change.
const SheetRow = memo(function SheetRow({ index, cells, columns, top, matched, current }: RowProps) {
  return (
    <div
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
      role="row"
      aria-rowindex={index + 2}
      data-slot="document-viewer-row"
      style={{ transform: `translateY(${String(top)}px)` }}
      className="absolute inset-x-0 top-0 h-(--row-height)"
    >
      <div
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
        role="rowheader"
        className="sticky start-0 z-1 flex h-full w-(--row-header-width) items-center justify-end border-e border-b bg-muted px-inline text-caption text-muted-foreground tabular-nums"
      >
        {index + 1}
      </div>
      {columns.map((column) => {
        const text = cells[column.index] ?? ""
        return (
          <div
            key={column.key}
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
            role="cell"
            aria-colindex={column.index + 2}
            data-match={matched?.has(column.index) ? "" : undefined}
            data-current-match={current === column.index ? "" : undefined}
            style={{
              insetInlineStart: `calc(var(--row-header-width) + ${String(column.start)}px)`,
              width: column.size,
            }}
            className={cn(
              "absolute top-0 h-full truncate border-e border-b px-inline leading-(--row-height) whitespace-pre",
              "data-match:bg-warning-soft data-match:text-warning-soft-foreground data-current-match:ring-2 data-current-match:ring-ring data-current-match:ring-inset",
              numeric.test(text) && "text-end tabular-nums",
            )}
          >
            {text}
          </div>
        )
      })}
    </div>
  )
})

type GridProps = Pick<DocumentRendererProps, "api" | "state"> & {
  grid: SheetGrid
  sheets: readonly string[]
  label: string
  labels: DocumentViewerLabels
  matches: readonly SheetMatch[]
}

function SheetGridView({ grid, sheets, label, labels, matches, api, state }: GridProps) {
  const { scale, match } = state
  const { connect, visibleRows, visibleColumns, rowHeight, totalWidth, totalHeight, scrollToCell } = useSheetVirtual(
    grid,
    scale,
  )
  const byRow = useMemo(() => {
    const rows = new Map<number, Set<number>>()
    for (const found of matches) {
      const columns = rows.get(found.row) ?? new Set<number>()
      columns.add(found.column)
      rows.set(found.row, columns)
    }
    return rows
  }, [matches])
  const currentMatch = matches[match]
  useSheetReports(api, sheets, matches, scale, { count: state.jump, to: state.jumpTo, match: state.match }, (found) => {
    scrollToCell(found.row, found.column)
  })
  const rowHeaderWidth = Math.round((String(grid.rows.length).length * 8 + 24) * scale)
  const style: CSSProperties = {
    ...cssVars({
      "--row-height": `${String(rowHeight)}px`,
      "--row-header-width": `${String(rowHeaderWidth)}px`,
    }),
    fontSize: `${String(Math.round(13 * scale * 100) / 100)}px`,
  }

  if (grid.rows.length === 0 || grid.columns === 0)
    return (
      <p data-slot="document-viewer-empty-sheet" className="m-auto p-inset-surface text-body-sm text-muted-foreground">
        {labels.emptySheet}
      </p>
    )

  return (
    <ScrollArea className="flex min-h-0 flex-1 flex-col">
      <ScrollAreaViewport
        // Perf: contain-strict, so cells coming and going while scrolling lay out only inside the viewport.
        className="min-h-0 flex-1 overscroll-contain contain-strict"
        ref={connect}
        render={(viewport) => <div {...viewport} data-slot="document-viewer-sheet-viewport" />}
      >
        <div
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
          role="table"
          aria-label={label}
          aria-rowcount={grid.rows.length + 1}
          aria-colcount={grid.columns + 1}
          dir="ltr"
          data-slot="document-viewer-sheet"
          style={{ ...style, width: rowHeaderWidth + totalWidth }}
          className="relative min-w-full bg-background text-foreground"
        >
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow */}
          <div role="rowgroup" className="sticky top-0 z-2 h-(--row-height)">
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow */}
            <div role="row" aria-rowindex={1} className="relative h-full">
              <div
                // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
                role="columnheader"
                aria-colindex={1}
                className="sticky start-0 z-1 h-full w-(--row-header-width) border-e border-b bg-muted"
              >
                <span className="sr-only">{labels.rowNumber}</span>
              </div>
              {visibleColumns.map((column) => (
                <div
                  key={column.key}
                  // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow
                  role="columnheader"
                  aria-colindex={column.index + 2}
                  style={{ insetInlineStart: rowHeaderWidth + column.start, width: column.size }}
                  className="absolute top-0 flex h-full items-center justify-center border-e border-b bg-muted text-caption font-medium text-muted-foreground"
                >
                  {columnName(column.index)}
                </div>
              ))}
            </div>
          </div>
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a two-way virtualized grid: rows and cells are placed absolutely, which table layout does not allow */}
          <div role="rowgroup" className="relative" style={{ height: totalHeight }}>
            {visibleRows.map((row) => (
              <SheetRow
                key={row.key}
                index={row.index}
                cells={grid.rows[row.index] ?? []}
                columns={visibleColumns}
                top={row.start}
                matched={byRow.get(row.index)}
                current={currentMatch?.row === row.index ? currentMatch.column : undefined}
              />
            ))}
          </div>
        </div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
      <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      <ScrollAreaCorner />
    </ScrollArea>
  )
}

function DocumentViewerSheet({ api, state, document, labels }: DocumentRendererProps) {
  const book = use(bookOf(document))
  const sheetIndex = book instanceof Error ? 0 : Math.min(state.sheet, Math.max(0, book.sheets.length - 1))
  const grid = book instanceof Error ? undefined : book.grid(sheetIndex)
  const matches = useMemo(() => (grid ? findInGrid(grid, state.query) : []), [grid, state.query])
  if (book instanceof Error || !grid) return <DocumentFailed labels={labels} />
  const names = book.sheets.map((name, position) => name || labels.untitledSheet(position + 1))
  const view = (
    <SheetGridView
      key={sheetIndex}
      grid={grid}
      sheets={book.sheets}
      label={(book.sheets.length < 2 && document.name) || (names[sheetIndex] ?? document.name)}
      labels={labels}
      matches={matches}
      api={api}
      state={state}
    />
  )
  if (book.sheets.length < 2)
    return (
      <div data-slot="document-viewer-body" className="flex min-h-0 flex-1 flex-col">
        {view}
      </div>
    )
  return (
    <Tabs
      value={String(sheetIndex)}
      onValueChange={(value, details) => {
        if (value === null) return
        details.cancel()
        api.selectSheet(Number(value), { reason: "item-press", event: details.event })
      }}
      data-slot="document-viewer-body"
      className="min-h-0 flex-1 gap-0"
    >
      {names.map((name, position) => (
        <TabsPanel
          key={`${String(position)}-${name}`}
          value={String(position)}
          className="flex min-h-0 flex-1 flex-col rounded-none focus-visible:ring-inset focus-visible:ring-offset-0"
        >
          {position === sheetIndex && view}
        </TabsPanel>
      ))}
      <div className="shrink-0 border-t bg-muted px-inset-item py-inline">
        <TabsList aria-label={labels.sheets}>
          {names.map((name, position) => (
            <TabsTab key={`${String(position)}-${name}`} value={String(position)}>
              {name}
            </TabsTab>
          ))}
        </TabsList>
      </div>
    </Tabs>
  )
}

export { DocumentViewerSheet }
