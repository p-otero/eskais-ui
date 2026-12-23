import { defineLabels, type LabelsOf } from "./define-labels.ts"
import { boardEn, dashboardEn } from "./catalog-en-records.ts"
import type { BoardLabels, DashboardLabels } from "../core/board-labels.ts"

/** `BoardLabels` in a locale; `useLabels(boardLabelsOf)` reads it in the layer's. */
export const boardLabelsOf: LabelsOf<BoardLabels> = /* @__PURE__ */ defineLabels(
  { board: boardEn },
  ({ t, other }) => ({
    name: (resources) => t("board.name", other(resources)),
    cards: (resources) => t("board.cards", other(resources)),
    wip: (count, limit) => t("board.wip", { count, limit }),
    moveTo: (title) => t("board.moveTo", { title }),
    loadedTotal: (field) => t("board.loadedTotal", { field }),
  }),
)

/** `DashboardLabels` in a locale; `useLabels(dashboardLabelsOf)` reads it in the layer's. */
export const dashboardLabelsOf: LabelsOf<DashboardLabels> = /* @__PURE__ */ defineLabels(
  { dashboard: dashboardEn },
  ({ t }) => ({
    figures: (name) => t("dashboard.figures", { name }),
    metrics: (name) => t("dashboard.metrics", { name }),
    target: (target) => t("dashboard.target", { target }),
    limit: (limit, usage) => t("dashboard.limit", { limit, usage }),
    comparison: t("dashboard.comparison"),
  }),
)
