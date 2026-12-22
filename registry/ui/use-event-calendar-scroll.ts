import { useCallback } from "react"

// Perf: waits for the browser's own layout, still before paint, rather than forcing one on mount.
function onceLaidOut(el: HTMLElement | null, run: (el: HTMLElement) => void) {
  if (!el || typeof ResizeObserver !== "function") return undefined
  const observer = new ResizeObserver(() => {
    observer.disconnect()
    run(el)
  })
  observer.observe(el)
  return () => {
    observer.disconnect()
  }
}

function scrollToTop(line: HTMLElement) {
  const viewport = line.closest("[data-slot=scroll-area-viewport]")
  if (viewport) viewport.scrollTop = line.offsetTop
}

/** A ref for the line a view opens at: it scrolls there once, so a person's own scroll stays. */
function useOpeningLine() {
  return useCallback((line: HTMLElement | null) => onceLaidOut(line, scrollToTop), [])
}

/** The same for a list of rows with `data-index`, some of which may not be rendered. */
function useOpeningRow(index: number, scrollToIndex: (index: number) => void) {
  return useCallback(
    (list: HTMLElement | null) =>
      onceLaidOut(list, (el) => {
        if (index <= 0) return
        const row = el.querySelector<HTMLElement>(`[data-index="${String(index)}"]`)
        if (row) scrollToTop(row)
        else scrollToIndex(index)
      }),
    [index, scrollToIndex],
  )
}

export { useOpeningLine, useOpeningRow }
