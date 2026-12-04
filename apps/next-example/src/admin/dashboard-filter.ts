import { z } from "zod"

import { OrderStatus } from "./schemas"

export const DashboardStatus = { all: "all", ...OrderStatus } as const

/** The dashboard's filter, in the URL (`/dashboard?status=pending`): the server reads it from `searchParams` too. */
export const dashboardFilter = z.object({
  status: z.enum(DashboardStatus).default(DashboardStatus.all),
})
