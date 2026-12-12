import type { ResolvedField } from "@eskais/app-sdk"

function previewText<T>(field: ResolvedField<T>, value: unknown) {
  if (value === undefined || value === null) return ""
  const options = typeof field.options === "function" ? undefined : field.options
  const text = (item: unknown) => options?.find((option) => option.value === String(item))?.label ?? String(item)
  return Array.isArray(value) ? value.map(text).join(", ") : text(value)
}

export { previewText }
