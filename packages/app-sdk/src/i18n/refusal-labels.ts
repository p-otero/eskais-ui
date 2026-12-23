import type { DataLabels } from "../core/data-labels.ts"
import type { MessageValues } from "./format.ts"

export function refusalLabelsOf(t: (key: string, values?: MessageValues) => string): DataLabels["refusals"] {
  return {
    readOnly: t("refusals.readOnly"),
    noSoftDelete: t("refusals.noSoftDelete"),
    noHistory: t("refusals.noHistory"),
    importFormats: (formats) => t("refusals.importFormats", { formats }),
    exportFormats: (formats) => t("refusals.exportFormats", { formats }),
    exportTooLarge: (count, limit) => t("refusals.exportTooLarge", { count, limit }),
    columnFull: (column, limit) => t("refusals.columnFull", { column, limit }),
    noSelection: t("refusals.noSelection"),
    nothingSelected: t("refusals.nothingSelected"),
    recordLacks: (name) => t("refusals.recordLacks", { name }),
    noExport: t("refusals.noExport"),
    emptyText: t("refusals.emptyText"),
    stillLoading: t("refusals.stillLoading"),
    alreadyRunning: t("refusals.alreadyRunning"),
    confirmHost: t("refusals.confirmHost"),
    fieldReadOnly: t("refusals.fieldReadOnly"),
    fieldHidden: t("refusals.fieldHidden"),
    recordChanged: t("refusals.recordChanged"),
    noRecordPage: t("refusals.noRecordPage"),
    nothingToRetry: t("refusals.nothingToRetry"),
  }
}
