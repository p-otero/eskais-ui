import { useCallback, useState } from "react"
import { flushSync } from "react-dom"

const STEP_REM = 0.25

/**
 * A day's width in rem once the days grow past `least` to fill the chart, or undefined while they don't. Give `ref` to
 * the track, `days` wide.
 */
function useGanttDayWidth(days: number, least: number) {
  const [day, setDay] = useState<number>()
  // Perf: reads the width the browser just laid out, before paint, so a chart renders again only when its days grow by a
  // step.
  const ref = useCallback(
    (track: HTMLElement | null) => {
      if (!track || typeof ResizeObserver !== "function") return undefined
      const observer = new ResizeObserver(([entry]) => {
        if (!entry) return
        const rem = Number.parseFloat(getComputedStyle(track.ownerDocument.documentElement).fontSize) || 16
        const width = Math.floor(entry.contentRect.width / Math.max(1, days) / rem / STEP_REM) * STEP_REM
        flushSync(() => {
          setDay(width > least ? width : undefined)
        })
      })
      observer.observe(track)
      return () => {
        observer.disconnect()
      }
    },
    [days, least],
  )
  return { day, ref }
}

export { useGanttDayWidth }
