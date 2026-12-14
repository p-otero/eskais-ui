import type { BoardLabels, DashboardLabels } from "../core/board-labels.ts"
import type { MessageValues } from "./format.ts"

type Translate = (key: string, values?: MessageValues) => string

export function boardLabelsOf(t: Translate, other: (name: string) => MessageValues): BoardLabels {
  return {
    name: (resources) => t("board.name", other(resources)),
    cards: (resources) => t("board.cards", other(resources)),
    wip: (count, limit) => t("board.wip", { count, limit }),
    moveTo: (title) => t("board.moveTo", { title }),
    loadedTotal: (field) => t("board.loadedTotal", { field }),
  }
}

export function dashboardLabelsOf(t: Translate): DashboardLabels {
  return {
    figures: (name) => t("dashboard.figures", { name }),
    metrics: (name) => t("dashboard.metrics", { name }),
    target: (target) => t("dashboard.target", { target }),
    comparison: t("dashboard.comparison"),
  }
}
