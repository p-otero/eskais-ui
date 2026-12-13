import type { ServiceFieldError } from "../core/errors.ts"

/** A server error on one field of one row: `rows[2].sku` is `{ index: 2, field: "sku" }`. */
export type RowFieldError = { index: number; field: string; message: string; code?: string }

/** `lines[2].quantity`, `lines.2.quantity` and `/lines/2/quantity` all read `lines.2.quantity`. */
export function fieldPathOf(path: string): string {
  return path
    .trim()
    .replace(/\[\s*["']?([^\]"']*)["']?\s*\]/gu, ".$1")
    .replaceAll("/", ".")
    .replace(/\.{2,}/gu, ".")
    .replace(/^\.|\.$/gu, "")
}

/** Each error's path in dot form, the first message per path: what a form's `setError` takes. */
export function fieldErrorsByPath(fields: readonly ServiceFieldError[] | undefined): Record<string, string> {
  const byPath: Record<string, string> = {}
  for (const field of fields ?? []) byPath[fieldPathOf(field.path)] ??= field.message
  return byPath
}

/** The errors under `collection` that name a row: `rows[2].sku`, `rows.2.sku`, or `rows[2]` itself (field `""`). */
export function rowErrorsOf(fields: readonly ServiceFieldError[] | undefined, collection: string): RowFieldError[] {
  const prefix = `${fieldPathOf(collection)}.`
  return (fields ?? []).flatMap((entry) => {
    const path = fieldPathOf(entry.path)
    if (!path.startsWith(prefix)) return []
    const [index, ...rest] = path.slice(prefix.length).split(".")
    if (index === undefined || !/^\d+$/u.test(index)) return []
    return [
      {
        index: Number(index),
        field: rest.join("."),
        message: entry.message,
        ...(entry.code === undefined ? {} : { code: entry.code }),
      },
    ]
  })
}
