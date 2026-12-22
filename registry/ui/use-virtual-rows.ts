"use client"

import type { VirtualItem } from "@ui-sdk/core"
import { useCallback, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"

import { SCROLLING_OVERFLOW } from "@/components/ui/scroll-area-model"
import * as engine from "@/components/ui/virtual-rows-engine"

type Rows = ReturnType<typeof engine.createRows>

const VIRTUALIZE_AUTO = "auto"
/** `"auto"` virtualizes past `VIRTUALIZE_THRESHOLD` rows. */
type Virtualize = boolean | typeof VIRTUALIZE_AUTO

const VIRTUALIZE_THRESHOLD = 200

type VirtualRowsOptions = {
  count: number
  virtualize?: Virtualize
  /** A row's estimated height in px before it is measured. */
  estimateSize?: number | ((index: number) => number)
  /** Keep it stable (`useCallback` over the ids): a new function makes the rows read their keys again. */
  getKey: (index: number) => string
  overscan?: number
  /**
   * The text find in page should find in each row, so it reaches rows that aren't rendered: UI SDK's findable
   * layers hold it in `hidden="until-found"` stand-ins and scroll a matched row in. Keep it stable.
   */
  findable?: (index: number) => string
  /**
   * The element the rows scroll in, when the caller knows it: saves looking for the nearest scrolling ancestor,
   * which reads every ancestor's computed style while the list mounts. Keep it stable.
   */
  scrollElement?: (anchor: HTMLElement) => HTMLElement | null
}

/** What a virtual list renders in a place: one of its rows, or a gap holding the space of rows it doesn't render. */
const SegmentType = { row: "row", gap: "gap" } as const

/** A rendered row, or a gap holding the space of the rows from `from` up to `to` that aren't rendered. */
type Segment =
  | { type: typeof SegmentType.row; index: number; key: string }
  | { type: typeof SegmentType.gap; size: number; from: number; to: number; key: string }

type Scroller = { element: HTMLElement | null; margin: number }

type RowsProps = {
  findable?: (index: number) => string
  count: number
  /** One size for every row, which the first measured row replaces, or a size per row. */
  estimate: number | ((index: number) => number)
  getKey: (index: number) => string
  margin: number
}

const noItems: VirtualItem[] = []
const noSubscription = () => () => undefined

function scrollParentOf(el: HTMLElement) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (SCROLLING_OVERFLOW.has(overflowY) && node.scrollHeight > node.clientHeight + 1) return node
  }
  return null
}

function marginIn(el: HTMLElement, scroller: HTMLElement | null) {
  const top = el.getBoundingClientRect().top
  if (!scroller) return top + globalThis.scrollY
  return top - scroller.getBoundingClientRect().top + scroller.scrollTop
}

function isVirtual(virtualize: Virtualize, count: number) {
  return virtualize === VIRTUALIZE_AUTO ? count > VIRTUALIZE_THRESHOLD : virtualize
}

function sizeOf(estimateSize: VirtualRowsOptions["estimateSize"]) {
  return estimateSize ?? 52
}

const sizeAt = (estimate: RowsProps["estimate"], index: number) =>
  typeof estimate === "number" ? estimate : estimate(index)

type VirtualRowsActions = {
  /** Renders a row now, wherever the list is scrolled, like one an agent is about to activate. */
  renderNow: (index: number) => void
}

/**
 * Renders only the rows in view (and the pinned one), in document flow: gaps take the place of the rows in between,
 * so a table keeps its rows in `tbody` and a list its items in `ul`. It scrolls with the nearest scrolling ancestor
 * of the element given to `anchor`, or the window when there is none. On UI SDK's virtualizer, through
 * `useSyncExternalStore`: the list renders again only when the rows in view change, not on every scroll event.
 */
function useVirtualRows({
  count,
  virtualize = "auto",
  estimateSize,
  getKey,
  overscan = 8,
  scrollElement: findScroller = scrollParentOf,
  findable,
}: VirtualRowsOptions) {
  const wanted = isVirtual(virtualize, count)
  const estimate = useMemo(() => sizeOf(estimateSize), [estimateSize])
  const [scroller, setScroller] = useState<Scroller | null>(null)
  const margin = scroller?.margin ?? 0
  // Perf: imported with the hook, since a list whose engine arrives later draws every row until then.
  const virtualRows = wanted ? engine : undefined
  const enabled = virtualRows !== undefined
  const [made, setMade] = useState<Rows | undefined>(undefined)
  let rows = made
  if (virtualRows && !rows) {
    rows = virtualRows.createRows({ count, estimate, getKey, margin, findable }, overscan)
    setMade(rows)
  }

  useLayoutEffect(() => {
    rows?.update({ count, estimate, getKey, margin, findable })
    // oxlint-disable-next-line p-otero/no-callback-prop-in-effect-deps -- a new getKey means new keys, which re-measure rows; List and DataTable memoize it, and a refresh never renders the parent unless the rows in view change
  }, [rows, count, estimate, getKey, margin, findable])
  useLayoutEffect(
    () => (virtualRows && rows && scroller ? virtualRows.connectRows(rows, scroller) : undefined),
    [virtualRows, rows, scroller],
  )

  const live = virtualRows !== undefined && scroller !== null ? rows : undefined
  const items = useSyncExternalStore(
    live ? live.subscribe : noSubscription,
    () => (live ? live.items() : noItems),
    () => noItems,
  )

  const anchor = useCallback(
    (node: HTMLElement | null) => {
      if (!node || !enabled) return
      const scrollElement = findScroller(node)
      setScroller({ element: scrollElement, margin: marginIn(node, scrollElement) })
    },
    [enabled, findScroller],
  )

  let segments: Segment[]
  if (!enabled) {
    segments = Array.from({ length: count }, (_, index) => ({ type: "row", index, key: getKey(index) }))
  } else if (!live) {
    segments =
      count > 0 ? [{ type: "gap", size: count * sizeAt(estimate, 0), from: 0, to: count, key: "gap-start" }] : []
  } else {
    segments = virtualRows.segmentsOf(items, live.size(), count)
  }

  const scrollToIndex = useCallback(
    (index: number) => {
      if (enabled) rows?.scrollToIndex(index)
    },
    [enabled, rows],
  )
  const pin = useCallback(
    (index: number | undefined) => {
      rows?.pin(index)
    },
    [rows],
  )
  const renderNow = useCallback(
    (index: number) => {
      if (!enabled || !rows) return
      rows.pin(index)
      flushSync(() => {
        rows.refreshNow()
      })
    },
    [enabled, rows],
  )
  const measureElement = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return undefined
      const index = Number(node.dataset.index)
      return Number.isInteger(index) ? rows?.measure(index, node) : undefined
    },
    [rows],
  )

  const actions: VirtualRowsActions = { renderNow }
  return {
    enabled,
    anchor,
    segments,
    pin,
    ...actions,
    rendered: (index: number) => !enabled || segments.some((s) => s.type === SegmentType.row && s.index === index),
    measureElement: enabled ? measureElement : undefined,
    scrollToIndex,
  }
}

export { scrollParentOf, SegmentType, useVirtualRows, VIRTUALIZE_AUTO, VIRTUALIZE_THRESHOLD }
export type { RowsProps, Scroller, Segment, Virtualize, VirtualRowsOptions }
