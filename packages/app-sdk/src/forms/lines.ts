/** How a record's lines are drawn: rows of one table, or one labelled group of fields per line ("Line 1"). */
export const LinesLayout = { table: "table", groups: "groups" } as const
export type LinesLayout = (typeof LinesLayout)[keyof typeof LinesLayout]

/** A running total under a list of lines: each line's amount, summed, in `currency` when given. */
export type LinesTotal = {
  amount: (line: Readonly<Record<string, unknown>>) => number
  /** An ISO 4217 code: the total prints as money. */
  currency?: string
}

/** A copy with the item at `from` moved to `to`; out-of-range indexes return the list unchanged. */
export function moveItem<Item>(list: readonly Item[], from: number, to: number): Item[] {
  const copy = [...list]
  if (from < 0 || from >= copy.length || to < 0 || to >= copy.length || from === to) return copy
  const [moved] = copy.splice(from, 1)
  if (moved !== undefined) copy.splice(to, 0, moved)
  return copy
}

/** Lines whose amount isn't a finite number count as 0, so a half-typed line doesn't blank the total. */
export function linesTotal<Line>(lines: readonly Line[], amount: (line: Line) => number): number {
  return lines.reduce((sum, line) => {
    const value = amount(line)
    return Number.isFinite(value) ? sum + value : sum
  }, 0)
}

/** `quantity × unitCost`, read as numbers from any line. */
export function quantityTimes(price: string, quantity = "quantity") {
  return (line: Readonly<Record<string, unknown>>): number => Number(line[quantity] ?? 0) * Number(line[price] ?? 0)
}
