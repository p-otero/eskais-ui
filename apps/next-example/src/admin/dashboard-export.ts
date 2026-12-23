import { defineAction } from "@eskais/app-sdk"
import { defineExport, ExportFormat } from "@eskais/app-sdk/files"

import { DashboardStatus } from "./dashboard-filter"
import { orders } from "./resources"

const latestOrders = defineExport(orders, {
  id: "orders.dashboardExport",
  formats: [ExportFormat.csv],
  columns: ["number", "total", "status", "placedAt"],
  filename: "orders.csv",
})

export const exportDashboard = defineAction({
  id: "orders.exportCsv",
  success: false,
  run: (input: { status: DashboardStatus }, context) =>
    latestOrders.run(
      { filter: input.status === DashboardStatus.all ? {} : { status: [input.status] }, sort: orders.defaultSort },
      context,
    ),
})
