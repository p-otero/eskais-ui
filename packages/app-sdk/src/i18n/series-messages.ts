import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { seriesEn } from "./catalog-en-records.ts"
import type { SeriesLabels } from "../core/series-labels.ts"
import type { MessageValues } from "./format.ts"

/** `SeriesLabels` in a locale; `useLabels(seriesLabelsOf)` reads it in the layer's. */
export const seriesLabelsOf: LabelsOf<SeriesLabels> = /* @__PURE__ */ defineLabels({ series: seriesEn }, ({ t }) => {
  const m = (key: string, values?: MessageValues) => t(`series.${key}`, values)
  return {
    frequency: m("frequency"),
    never: m("never"),
    daily: m("daily"),
    weekly: m("weekly"),
    ends: m("ends"),
    until: m("until"),
    count: m("count"),
    untilDate: m("untilDate"),
    times: m("times"),
    summary: (count, last) => m("summary", { count, last }),
    conflicts: (count) => m("conflicts", { count }),
    skip: m("skip"),
    created: (count, skipped) => m("created", { count, skipped }),
    scope: { single: m("scope.single"), following: m("scope.following"), all: m("scope.all") },
  }
})
