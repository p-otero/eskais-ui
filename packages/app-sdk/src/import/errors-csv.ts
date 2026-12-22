import { isObject, isRecord } from "../core/guards.ts"
import { toCsv } from "../export/csv.ts"
import { typedValues } from "../resource/amounts.ts"
import type { ResolvedField } from "../resource/resource.ts"
import { valueAt } from "../services/memory-query.ts"
import type { ImportRow } from "./import.ts"

function cellOf(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (Array.isArray(value)) return value.map(cellOf).join(", ")
  return isObject(value) ? JSON.stringify(value) : String(value)
}

/** The rows an import refused, as people wrote them, with why. */
export function errorsCsv<T>(
  fields: readonly ResolvedField<T>[],
  invalid: readonly ImportRow<T>[],
  { errorColumn, lineColumn }: { errorColumn: string; lineColumn: string },
): string {
  const shown = invalid.map((row) => ({
    ...row,
    values: isRecord(row.values) ? typedValues(fields, row.values, row.related) : {},
  }))
  const keys = [...new Set(shown.flatMap((row) => Object.keys(row.values)))]
  return toCsv(shown, [
    { key: "line", label: lineColumn, format: (row) => String(row.line) },
    ...keys.map((key) => ({
      key,
      label: key,
      format: (row: (typeof shown)[number]) => cellOf(valueAt(row.values, key)),
    })),
    {
      key: "issues",
      label: errorColumn,
      format: (row) =>
        row.issues.map((issue) => (issue.field === "" ? issue.message : `${issue.field}: ${issue.message}`)).join("; "),
    },
  ])
}
