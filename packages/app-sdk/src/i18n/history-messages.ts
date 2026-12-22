import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { historyEn } from "./catalog-en-history.ts"
import type { HistoryLabels } from "../core/history-labels.ts"
import type { MessageValues } from "./format.ts"

/** `HistoryLabels` in a locale; `useLabels(historyLabelsOf)` reads it in the layer's. */
export const historyLabelsOf: LabelsOf<HistoryLabels> = /* @__PURE__ */ defineLabels(
  { history: historyEn },
  ({ t }) => {
    const h = (key: string, values?: MessageValues) => t(`history.${key}`, values)
    return {
      title: h("title"),
      view: h("view"),
      of: (title) => h("of", { title }),
      empty: h("empty"),
      loadMore: h("loadMore"),
      notAllowed: h("notAllowed"),
      created: h("created"),
      updated: h("updated"),
      removed: h("removed"),
      someone: h("someone"),
      entry: (kind, actor, fields) => h("entry", { kind, actor, fields }),
      did: (actor, did) => h("did", { actor, did }),
      atStep: (entry, step) => h("atStep", { entry, step }),
      withReason: (entry, reason) => h("withReason", { entry, reason }),
      change: (field, before, after) => h("change", { field, before, after }),
      hidden: (field) => h("hidden", { field }),
      field: h("field"),
      before: h("before"),
      after: h("after"),
      hiddenValue: h("hiddenValue"),
      row: (field, id) => h("row", { field, id }),
      inRow: (field, row) => h("inRow", { field, row }),
      rowAdded: (row) => h("rowAdded", { row }),
      rowRemoved: (row) => h("rowRemoved", { row }),
      changes: (count) => h("changes", { count }),
      noChanges: h("noChanges"),
      reason: (reason) => h("reason", { reason }),
      noEntry: (entry) => h("noEntry", { entry }),
      noMore: h("noMore"),
    }
  },
)
