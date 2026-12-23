import { amountText, type Formatter, type ImportLabels, type ResolvedField } from "@eskais/app-sdk"
import { type ImportSummary } from "@eskais/app-sdk/files"

const namedLines = 10

/** A row's value as the preview shows it; an amount in minor units in its own currency, read from the row. */
function previewText<T>(field: ResolvedField<T>, value: unknown, row: unknown, fmt: Formatter) {
  if (value === undefined || value === null) return ""
  if (field.minorUnits === true && typeof value === "number")
    return amountText(fmt, { ...field, typed: true }, value, row)
  const options = typeof field.options === "function" ? undefined : field.options
  const text = (item: unknown) => options?.find((option) => option.value === String(item))?.label ?? String(item)
  return Array.isArray(value) ? value.map(text).join(", ") : text(value)
}

type SummaryWording = {
  labels: Pick<ImportLabels, "importSummary" | "importLeftOutOf">
  fieldLabel: (path: string) => string | undefined
  locale: string
}

/** How an import went: its counts, then a sentence per field whose values a rule left out. */
function summaryTexts(summary: ImportSummary, { labels, fieldLabel, locale }: SummaryWording) {
  const { created, updated, failed, cancelled } = summary
  return {
    counts: labels.importSummary({ created, updated, failed: failed.length, cancelled }, locale),
    leftOut: summary.leftOut.map(({ field, count, lines }) => {
      const named = `${lines.slice(0, namedLines).join(", ")}${lines.length > namedLines ? "…" : ""}`
      return labels.importLeftOutOf(fieldLabel(field) ?? field, count, named, locale)
    }),
  }
}

export { previewText, summaryTexts }
