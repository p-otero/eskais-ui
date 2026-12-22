import type { ImportLabels } from "../core/data-labels.ts"
import { importEn } from "./catalog-en-import.ts"
import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { flag } from "./flag.ts"

/** What importing records from a file says; `useLabels(importLabelsOf)` reads it in the layer's language. */
export const importLabelsOf: LabelsOf<ImportLabels> = /* @__PURE__ */ defineLabels(importEn, ({ t, other }) => ({
  importTitle: (name) => t("importTitle", other(name)),
  importTool: (name) => t("importTool", other(name)),
  importNoRows: t("importNoRows"),
  columnField: (column) => t("columnField", { column }),
  skipColumn: t("skipColumn"),
  importReady: (valid, invalid) => t("importReady", { valid, invalid }),
  importPlanned: (created, updated) => t("importPlanned", { created, updated }),
  importRows: (count) => t("importRows", { count }),
  downloadErrors: t("downloadErrors"),
  importing: (done, total) => t("importing", { done, total }),
  importSummary: ({ created, updated, failed, cancelled }) =>
    t("importSummary", { created, updated, failed, cancelled: flag(cancelled) }),
  importLeftOut: (count) => t("importLeftOut", { count }),
  importLeftOutOf: (field, count, lines) => t("importLeftOutOf", { field, count, lines }),
  line: t("line"),
  errorColumn: t("errorColumn"),
  importUnreadable: t("importUnreadable"),
  sheet: t("sheet"),
}))
