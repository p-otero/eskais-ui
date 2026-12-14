import { amountText, type Formatter, type ResolvedField } from "@eskais/app-sdk"

/** A row's value as the preview shows it; an amount in minor units in its own currency, read from the row. */
function previewText<T>(field: ResolvedField<T>, value: unknown, row: unknown, fmt: Formatter) {
  if (value === undefined || value === null) return ""
  if (field.minorUnits === true && typeof value === "number") return amountText(fmt, field, value, row)
  const options = typeof field.options === "function" ? undefined : field.options
  const text = (item: unknown) => options?.find((option) => option.value === String(item))?.label ?? String(item)
  return Array.isArray(value) ? value.map(text).join(", ") : text(value)
}

export { previewText }
