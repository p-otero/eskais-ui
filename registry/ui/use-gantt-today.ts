import { useCallback } from "react"

const PAST_SHARE = 1 / 3

function showDay(line: Element) {
  const viewport = line.closest("[data-slot=scroll-area-viewport]")
  if (!viewport) return
  const { direction, scrollPaddingInlineStart } = getComputedStyle(viewport)
  const resource = Number.parseFloat(scrollPaddingInlineStart) || 0
  const view = viewport.getBoundingClientRect()
  const at = line.getBoundingClientRect().left
  const rtl = direction === "rtl"
  const room = view.width - resource
  const past = rtl ? view.right - resource - at : at - view.left - resource
  if (past >= 0 && past < room) return
  const move = past - room * PAST_SHARE
  viewport.scrollLeft += rtl ? -move : move
}

/**
 * A ref for today's line: a chart too narrow for its days opens on today, with some of the past before it. It scrolls
 * once, so the zoom and a person's own scroll stay.
 */
function useGanttToday() {
  // Perf: waits for the browser's own layout, still before paint, rather than forcing one on mount.
  return useCallback((line: HTMLElement | null) => {
    if (!line || typeof ResizeObserver !== "function") return undefined
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      showDay(line)
    })
    observer.observe(line)
    return () => {
      observer.disconnect()
    }
  }, [])
}

export { useGanttToday }
