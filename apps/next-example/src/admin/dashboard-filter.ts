import { z } from "zod"

import { orderStatus } from "./schemas"

export const DashboardStatus = { all: "all", ...orderStatus.values } as const
export type DashboardStatus = (typeof DashboardStatus)[keyof typeof DashboardStatus]

export const dashboardFilter = z.object({
  status: z.enum(DashboardStatus).default(DashboardStatus.all),
})
