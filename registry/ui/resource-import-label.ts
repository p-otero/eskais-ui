import type { DataLabels } from "@eskais/app-sdk"
import { FileFormat } from "@eskais/app-sdk/files"

/** What the button that opens an import says: "Import CSV" for one that only takes CSV. */
function importLabel(labels: DataLabels, { formats }: { formats: readonly FileFormat[] }): string {
  return formats.length === 1 && formats[0] === FileFormat.csv ? labels.importCsv : labels.importFile
}

export { importLabel }
