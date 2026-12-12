import type { GanttBar, GanttRow } from "@/components/ui/schedule-gantt-model"

/** How many rows Page Up and Page Down move, about what the chart shows at once. */
const PAGE_ROWS = 10

type PressedKeys = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">

function nearestBar(row: GanttRow | undefined, day: number): GanttBar | undefined {
  return row?.bars.reduce<GanttBar | undefined>(
    (best, bar) => (best === undefined || Math.abs(bar.from - day) < Math.abs(best.from - day) ? bar : best),
    undefined,
  )
}

/** The nearest bar in the first row with one, from `at` on by `step`. */
function barFrom(rows: readonly GanttRow[], at: number, step: 1 | -1, day: number): GanttBar | undefined {
  for (let row = at; row >= 0 && row < rows.length; row += step) {
    const bar = nearestBar(rows[row], day)
    if (bar) return bar
  }
  return undefined
}

/** A page away, or the last row with a bar before the chart ends; never back past the row it left. */
function barAPageAway(rows: readonly GanttRow[], at: number, step: 1 | -1, day: number): GanttBar | undefined {
  const target = Math.min(rows.length - 1, Math.max(0, at + step * PAGE_ROWS))
  const beyond = barFrom(rows, target, step, day)
  if (beyond) return beyond
  for (let row = target; row !== at; row -= step) {
    const bar = nearestBar(rows[row], day)
    if (bar) return bar
  }
  return undefined
}

/**
 * The bar a key moves focus to from the bar `id`, rendered or not: Left and Right along the row, Up and Down to the
 * nearest bar of the next row with one, Page Up and Page Down by a page of rows, Home and End to the row's ends, or to
 * the chart's with Ctrl or ⌘.
 */
function barAfterKey(
  event: PressedKeys,
  { rows, id, rtl }: { rows: readonly GanttRow[]; id: string; rtl: boolean },
): string | undefined {
  if (event.altKey || event.shiftKey) return undefined
  const at = rows.findIndex((row) => row.bars.some((bar) => bar.task.id === id))
  const row = rows[at]
  const index = row?.bars.findIndex((bar) => bar.task.id === id) ?? -1
  const current = row?.bars[index]
  if (!row || !current) return undefined
  const mod = event.ctrlKey || event.metaKey
  if (event.key === "Home") return (mod ? rows.find((entry) => entry.bars.length > 0) : row)?.bars[0]?.task.id
  if (event.key === "End") {
    return (mod ? rows.findLast((entry) => entry.bars.length > 0) : row)?.bars.at(-1)?.task.id
  }
  if (mod) return undefined
  switch (event.key) {
    case rtl ? "ArrowLeft" : "ArrowRight":
      return row.bars[index + 1]?.task.id
    case rtl ? "ArrowRight" : "ArrowLeft":
      return row.bars[index - 1]?.task.id
    case "ArrowDown":
      return barFrom(rows, at + 1, 1, current.from)?.task.id
    case "ArrowUp":
      return barFrom(rows, at - 1, -1, current.from)?.task.id
    case "PageDown":
      return barAPageAway(rows, at, 1, current.from)?.task.id
    case "PageUp":
      return barAPageAway(rows, at, -1, current.from)?.task.id
    default:
      return undefined
  }
}

export { barAfterKey }
