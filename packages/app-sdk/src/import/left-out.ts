import type { ImportLeftOut, ImportRow } from "./import.ts"

/** The values `rows` came with and a rule left out, by field: `lines.0.reason` counts as `lines.reason`. */
export function leftOutOf(rows: readonly ImportRow<unknown>[]): ImportLeftOut[] {
  const found = rows.flatMap(({ line, leftOut = [] }) =>
    leftOut.map((path) => ({ line, field: path.replace(/\.\d+(?=\.)/gu, "") })),
  )
  return [...Map.groupBy(found, (entry) => entry.field)].map(([field, entries]) => ({
    field,
    count: entries.length,
    lines: [...new Set(entries.map((entry) => entry.line))],
  }))
}
