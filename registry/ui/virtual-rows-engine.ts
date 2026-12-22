"use client"

import { createVirtualizer, type VirtualItem } from "@ui-sdk/core"

import { layersBesideViewport, windowScroller } from "@/components/ui/scroll-area-layers"
import type { RowsProps, Scroller, Segment } from "@/components/ui/use-virtual-rows"
import { isElementOf } from "@/lib/narrow"

type Row = { index: number; key: string; size?: number; stop?: () => void }

// Workaround: Safari before 15.4 has no `borderBoxSize`, which the DOM types always give.
function boxHeight(entry: ResizeObserverEntry) {
  const sizes = entry.borderBoxSize as readonly ResizeObserverSize[] | undefined
  return sizes?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height
}

type RowsRendering = {
  /** The rows to render: the virtualizer's, or the ones React has while a change waits for the next paint. */
  items: () => readonly VirtualItem[]
  /** Reads the list again and renders the change now, whatever it is. */
  refreshNow: () => void
  /** Follows the scroller's scroll events. */
  follow: (scroller: { top: () => number; height: () => number }) => void
  /** Scrolls the least that shows a rendered row whole, from where the list was at its last scroll event. */
  scrollToIndex: (index: number) => void
}

function createRows(initial: RowsProps, overscan: number) {
  let props = initial
  let pinned: number | undefined
  let learned: number | undefined
  const estimateAt = (index: number) =>
    typeof props.estimate === "number" ? (learned ?? props.estimate) : props.estimate(index)
  const findable = initial.findable !== undefined
  const virtualizer = createVirtualizer({
    count: () => props.count,
    estimate: estimateAt,
    key: (index) => props.getKey(index),
    overscan,
    get scrollMargin() {
      return props.margin
    },
    keep: () => (pinned === undefined || pinned >= props.count ? [] : [pinned]),
    ...(findable ? { findable: (index: number) => props.findable?.(index) ?? "" } : {}),
  })
  // Perf: the sizes the virtualizer was given, by key. Every size it records lays out all the rows again, once per row
  // (50,000 keys read for one row of a 50,000-commit history), so a row whose size it already has never reaches it.
  const given = new Map<string, number>()
  const knownSize = (row: Row) => given.get(row.key) ?? estimateAt(row.index)
  const give = (row: Row, el: HTMLElement, size: number) => {
    row.stop = virtualizer.measure(row.index, el)
    given.set(row.key, size)
  }
  // Perf: one observer for every row, whose callbacks come after the browser's layout and before paint, so a size is
  // read for free and a row never shows at a wrong one.
  const joining = new Map<Element, Row>()
  const sizes =
    typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            const row = joining.get(entry.target)
            if (!row || row.stop) {
              sizes?.unobserve(entry.target)
              continue
            }
            const size = boxHeight(entry)
            if (!size) continue
            if (learned === undefined && typeof props.estimate === "number") {
              learned = size
              virtualizer.refresh()
            }
            if (findable || size !== knownSize(row)) {
              sizes?.unobserve(entry.target)
              if (isElementOf(entry.target, "HTMLElement")) give(row, entry.target, size)
            }
          }
        })
      : undefined
  // Spec: focusing a row scrolls the browser's way, centring a row that was out of view; aligning from the last
  // scroll position instead brings in one row per arrow key.
  let seen: number | undefined
  let view: { top: () => number; height: () => number } | undefined

  // Perf: a change that only moves rows already rendered out of view reaches React after the next paint instead of
  // inside the key press; a row coming into view renders at once.
  let shown: readonly VirtualItem[] = []
  let shownSize = 0
  let pending = 0
  let published = 0
  let urgent = false
  const listeners = new Set<() => void>()
  const publish = () => {
    pending = 0
    for (const listener of listeners) listener()
  }
  const covered = (next: readonly VirtualItem[]) => {
    if (!view || shown.length === 0 || virtualizer.size() !== shownSize) return false
    const top = view.top() - props.margin
    const bottom = top + view.height()
    const before = new Map(shown.map((item) => [item.index, item]))
    for (const item of next) {
      const was = before.get(item.index)
      if (was) {
        if (was.start !== item.start || was.size !== item.size || was.key !== item.key) return false
      } else if (item.start + item.size > top && item.start < bottom) return false
    }
    return true
  }
  virtualizer.subscribe(() => {
    if (listeners.size === 0) return
    if (urgent) publish()
    else if (pending === 0 && typeof requestAnimationFrame === "function" && covered(virtualizer.items())) {
      const at = ++published
      pending = at
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (pending === at) publish()
        }),
      )
    } else if (pending === 0 || !covered(virtualizer.items())) publish()
  })
  const rendering: RowsRendering = {
    items() {
      if (pending === 0) {
        shown = virtualizer.items()
        shownSize = virtualizer.size()
      }
      return shown
    },
    refreshNow() {
      urgent = true
      virtualizer.refresh()
      urgent = false
      if (pending !== 0) publish()
    },
    follow(scroller) {
      view = scroller
      seen = scroller.top()
    },
    scrollToIndex(index) {
      const item = view && virtualizer.items().find((row) => row.index === index)
      if (!view || !item || seen === undefined) {
        virtualizer.scrollToIndex(index, { align: "auto" })
        return
      }
      const end = item.start + props.margin + item.size
      if (item.start < seen) virtualizer.scrollToIndex(index, { align: "start" })
      else if (end > seen + view.height()) virtualizer.scrollToIndex(index, { align: "end" })
      else return
      seen = view.top()
    },
  }
  return {
    findable,
    virtualizer,
    ...rendering,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    size: () => shownSize,
    update: (next: RowsProps) => {
      props = next
      virtualizer.refresh()
    },
    pin: (index: number | undefined) => {
      pinned = index
    },
    measure: (index: number, el: HTMLElement) => {
      const row: Row = { index, key: props.getKey(index) }
      joining.set(el, row)
      if (sizes) sizes.observe(el)
      else row.stop = virtualizer.measure(index, el)
      return () => {
        sizes?.unobserve(el)
        if (joining.get(el) === row) joining.delete(el)
        row.stop?.()
      }
    },
  }
}

function connectRows(rows: ReturnType<typeof createRows>, scroller: Scroller) {
  const options = { findable: rows.findable }
  const { element } = scroller
  const target: HTMLElement | Window = element ?? globalThis.window
  const view = element
    ? { top: () => element.scrollTop, height: () => element.clientHeight }
    : { top: () => globalThis.scrollY, height: () => globalThis.innerHeight }
  const onScroll = () => {
    rows.follow(view)
  }
  onScroll()
  target.addEventListener("scroll", onScroll, { passive: true })
  if (element) {
    const restore = layersBesideViewport(element)
    const disconnect = rows.virtualizer.connect(element, options)
    return () => {
      disconnect()
      restore()
      element.removeEventListener("scroll", onScroll)
    }
  }
  const disconnect = rows.virtualizer.connect(windowScroller(globalThis.window), options)
  const onResize = () => {
    rows.virtualizer.refresh()
  }
  globalThis.addEventListener("resize", onResize)
  return () => {
    disconnect()
    globalThis.removeEventListener("scroll", onScroll)
    globalThis.removeEventListener("resize", onResize)
  }
}

function segmentsOf(items: readonly VirtualItem[], total: number, count: number) {
  const segments: Segment[] = []
  let position = 0
  let next = 0
  for (const item of items) {
    if (item.index > next) {
      const key = next === 0 ? "gap-start" : `gap-${String(next)}`
      segments.push({ type: "gap", size: Math.max(0, item.start - position), from: next, to: item.index, key })
    }
    segments.push({ type: "row", index: item.index, key: item.key })
    position = item.start + item.size
    next = item.index + 1
  }
  if (next < count)
    segments.push({ type: "gap", size: Math.max(0, total - position), from: next, to: count, key: "gap-end" })
  return segments
}

export { connectRows, createRows, segmentsOf }
