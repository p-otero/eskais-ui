import type { DataLabels } from "../core/data-labels.ts"
import { lookup, type Locale } from "./locale.ts"

const rowIndex = /\.\d+(?=\.|$)/gu

/**
 * Where the locale words a code for one field: `resources.orders.errors.amount.exceeds_total`. A line's field has no
 * index: `lines.2.quantity` is `resources.orders.errors.lines.quantity`.
 */
export function fieldErrorKey(resource: string, path: string, code: string): string {
  return `resources.${resource}.errors.${path.replace(rowIndex, "")}.${code}`
}

export function issuesOf(locale: Locale, scoped: Locale, resource: string | undefined): DataLabels["issues"] {
  return ({ code, params, label, field }) => {
    const values = { ...params, ...(label === undefined ? {} : { label, field: label }) }
    const own =
      resource === undefined || field === undefined
        ? undefined
        : lookup(locale, fieldErrorKey(resource, field, code), values)
    return own ?? lookup(scoped, `issues.${code}`, values)
  }
}
