import type { DataLabels } from "@eskais/app-sdk"
import { ExportFormat } from "@eskais/app-sdk/files"

/** The formats an `exporter` offers, without what writes them. */
function exportFormatsOf(exporter: boolean | { formats: readonly ExportFormat[] }): readonly ExportFormat[] {
  if (exporter === false) return []
  return exporter === true ? [ExportFormat.csv] : exporter.formats
}

/** What a button that exports `format` says. */
function exportLabel(labels: DataLabels, format: ExportFormat): string {
  if (format === ExportFormat.xlsx) return labels.exportXlsx
  return format === ExportFormat.json ? labels.exportJson : labels.exportCsv
}

export { exportFormatsOf, exportLabel }
