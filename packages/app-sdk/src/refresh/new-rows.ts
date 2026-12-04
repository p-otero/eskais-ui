import type { Page } from "../core/contracts.ts"

export type HeldPage<T> = {
  /** What the list keeps showing: its rows in their order, each as the reload read it. */
  page: Page<T>
  /** The rows the reload found that weren't shown, held back. */
  added: readonly T[]
}

/**
 * Merges a background reload into the page on screen without moving it: shown rows keep their place and take the
 * reload's values, rows that are gone leave, and rows that are new wait in `added`. A row the reload no longer has
 * stays while new rows are held, since they pushed it to the next page rather than deleting it.
 */
export function holdNewRows<T>(shown: Page<T>, fresh: Page<T>, idOf: (row: T) => string): HeldPage<T> {
  const freshById = new Map(fresh.items.map((row) => [idOf(row), row]))
  const shownIds = new Set(shown.items.map(idOf))
  const added = fresh.items.filter((row) => !shownIds.has(idOf(row)))
  const items = shown.items.flatMap((row) => {
    const latest = freshById.get(idOf(row))
    if (latest !== undefined) return [latest]
    return added.length > 0 ? [row] : []
  })
  const total = fresh.total === undefined ? shown.total : fresh.total - added.length
  return { page: { ...fresh, items, ...(total === undefined ? {} : { total }) }, added }
}
