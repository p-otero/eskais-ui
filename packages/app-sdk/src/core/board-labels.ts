export type BoardLabels = {
  /** The board's name: "Tasks board". */
  name: (resources: string) => string
  /** The agents' group of moves: "Tasks cards". */
  cards: (resources: string) => string
  /** A column's count with its WIP limit: "2/3". */
  wip: (count: number, limit: number) => string
  /** A card's menu of columns: "Move Write the brief to…". */
  moveTo: (title: string) => string
  /** A column's total on a board that stopped at its `limit`: "Amount (loaded cards)". */
  loadedTotal: (field: string) => string
}

export type DashboardLabels = {
  /** The row of figures: "Sales figures". */
  figures: (dashboard: string) => string
  /** The agents' group: "Sales metrics". */
  metrics: (dashboard: string) => string
  /** Under a value with a target: "Target $5,000". */
  target: (target: string) => string
  /** Under a value with a limit, with its share: "Limit 50 (84%)". */
  limit: (limit: string, usage: string) => string
  /** What the change compares with. */
  comparison: string
}

export const boardLabelsEn: BoardLabels = {
  name: (resources) => `${resources} board`,
  cards: (resources) => `${resources} cards`,
  wip: (count, limit) => `${String(count)}/${String(limit)}`,
  moveTo: (title) => `Move ${title} to…`,
  loadedTotal: (field) => `${field} (loaded cards)`,
}

export const boardLabelsEs: BoardLabels = {
  name: (resources) => `Tablero de ${resources.toLocaleLowerCase()}`,
  cards: (resources) => `Tarjetas de ${resources.toLocaleLowerCase()}`,
  wip: (count, limit) => `${String(count)}/${String(limit)}`,
  moveTo: (title) => `Mover ${title} a…`,
  loadedTotal: (field) => `${field} (tarjetas cargadas)`,
}

export const dashboardLabelsEn: DashboardLabels = {
  figures: (dashboard) => `${dashboard} figures`,
  metrics: (dashboard) => `${dashboard} metrics`,
  target: (target) => `Target ${target}`,
  limit: (limit, usage) => `Limit ${limit} (${usage})`,
  comparison: "vs the period before",
}

export const dashboardLabelsEs: DashboardLabels = {
  figures: (dashboard) => `Cifras de ${dashboard}`,
  metrics: (dashboard) => `Métricas de ${dashboard}`,
  target: (target) => `Objetivo: ${target}`,
  limit: (limit, usage) => `Límite: ${limit} (${usage})`,
  comparison: "frente al periodo anterior",
}
