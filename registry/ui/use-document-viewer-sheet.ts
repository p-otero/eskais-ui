import { createVirtualizer } from "@ui-sdk/core"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { DocumentViewerApi } from "@/components/ui/document-viewer-renderer"
import { layersBesideViewport } from "@/components/ui/scroll-area-layers"
import type { SheetGrid } from "@/lib/sheet-reader"
import { DocumentJump } from "@/components/ui/document-viewer-primitive"

const ROW_HEIGHT = 28
const CHAR_WIDTH = 7.5
const CELL_PADDING = 20
const COLUMN_MIN = 64
const COLUMN_MAX = 320
const SAMPLE_ROWS = 200

type SheetMatch = { row: number; column: number }

/** Every cell holding `query`, case-insensitively, row by row. */
function findInGrid(grid: SheetGrid, query: string): SheetMatch[] {
  const needle = query.trim().toLocaleLowerCase()
  if (needle === "") return []
  const found: SheetMatch[] = []
  grid.rows.forEach((row, rowIndex) => {
    row.forEach((text, column) => {
      if (text !== "" && text.toLocaleLowerCase().includes(needle)) found.push({ row: rowIndex, column })
    })
  })
  return found
}

/** A column's letters, as a spreadsheet names it: A to Z, then AA. */
function columnName(index: number) {
  let name = ""
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26))
    name = String.fromCharCode(65 + ((rest - 1) % 26)) + name
  return name
}

// Perf: widths come from the first rows only, so a sheet of 100,000 rows sizes its columns in the same time as one of 200.
function columnWidths(grid: SheetGrid, scale: number) {
  const widths = Array.from({ length: grid.columns }, (_, column) => columnName(column).length)
  const sample = Math.min(grid.rows.length, SAMPLE_ROWS)
  for (let row = 0; row < sample; row += 1) {
    const cells = grid.rows[row]!
    for (let column = 0; column < cells.length; column += 1) {
      const length = cells[column]!.length
      if (length > widths[column]!) widths[column] = length
    }
  }
  return widths.map((chars) =>
    Math.round(Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, chars * CHAR_WIDTH + CELL_PADDING)) * scale),
  )
}

type SheetSizes = { grid: SheetGrid; rowHeight: number; widths: readonly number[] }

function createSheetVirtual(initial: SheetSizes) {
  let sizes = initial
  const rows = createVirtualizer({ count: () => sizes.grid.rows.length, estimate: () => sizes.rowHeight, overscan: 8 })
  const columns = createVirtualizer({
    count: () => sizes.grid.columns,
    estimate: (index) => sizes.widths[index] ?? COLUMN_MIN,
    horizontal: true,
    overscan: 2,
  })
  return {
    rows,
    columns,
    // Workaround: UI SDK's virtualizer types its closures as methods; these pass them on as functions.
    subscribeRows: (listener: () => void) => rows.subscribe(listener),
    visibleRows: () => rows.items(),
    subscribeColumns: (listener: () => void) => columns.subscribe(listener),
    visibleColumns: () => columns.items(),
    update: (next: SheetSizes) => {
      sizes = next
      rows.reset()
      columns.reset()
      rows.refresh()
      columns.refresh()
    },
  }
}

/**
 * The grid's two virtualizers on one scroller: the rows in view and the columns in view, each rendered again only
 * when its own set changes. Sizes follow the zoom.
 */
function useSheetVirtual(grid: SheetGrid, scale: number) {
  const rowHeight = Math.round(ROW_HEIGHT * scale)
  const widths = useMemo(() => columnWidths(grid, scale), [grid, scale])
  const [virtual] = useState(() => createSheetVirtual({ grid, rowHeight, widths }))
  useLayoutEffect(() => {
    virtual.update({ grid, rowHeight, widths })
  }, [virtual, grid, rowHeight, widths])
  const visibleRows = useSyncExternalStore(virtual.subscribeRows, virtual.visibleRows, virtual.visibleRows)
  const visibleColumns = useSyncExternalStore(virtual.subscribeColumns, virtual.visibleColumns, virtual.visibleColumns)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!scroller) return
    const restore = layersBesideViewport(scroller)
    const stopRows = virtual.rows.connect(scroller)
    const stopColumns = virtual.columns.connect(scroller)
    return () => {
      stopColumns()
      stopRows()
      restore()
    }
  }, [scroller, virtual])
  return {
    visibleRows,
    visibleColumns,
    rowHeight,
    totalWidth: widths.reduce((sum, width) => sum + width, 0),
    totalHeight: grid.rows.length * rowHeight,
    connect: setScroller,
    scrollToCell: (row: number, column: number) => {
      virtual.rows.scrollToIndex(row, { align: "center" })
      virtual.columns.scrollToIndex(column, { align: "auto" })
    },
  }
}

/** Tells the viewer what the book holds and how many cells match, and scrolls to a match when one is asked for. */
function useSheetReports(
  api: DocumentViewerApi,
  sheets: readonly string[],
  matches: readonly SheetMatch[],
  scale: number,
  jump: { count: number; to: typeof DocumentJump.page | typeof DocumentJump.match; match: number },
  scrollTo: (match: SheetMatch) => void,
) {
  useEffect(() => {
    api.report({ sheets: [...sheets], pageCount: 0 })
  }, [api, sheets])
  useEffect(() => {
    api.report({ scale })
  }, [api, scale])
  useEffect(() => {
    api.reportMatches(matches.length)
  }, [api, matches])
  const show = useEffectEvent((index: number) => {
    const match = matches[index]
    if (match) scrollTo(match)
  })
  useEffect(() => {
    if (jump.to === DocumentJump.match && jump.count > 0) show(jump.match)
  }, [jump.count, jump.to, jump.match])
}

export { columnName, findInGrid, useSheetReports, useSheetVirtual }
export type { SheetMatch }
