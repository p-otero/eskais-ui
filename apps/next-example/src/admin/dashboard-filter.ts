import { z } from "zod"

import { OrderStatus } from "./schemas"

export const DashboardStatus = { all: "all", ...OrderStatus } as const

export const dashboardFilter = z.object({
  status: z.enum(DashboardStatus).default(DashboardStatus.all),
})
