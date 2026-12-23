import { defineUrlState } from "@eskais/app-sdk"
import { z } from "zod"

import { orderStatus } from "./schemas"

export const DashboardStatus = { all: "all", ...orderStatus.values } as const

export const Period = { day: "day", week: "week", month: "month" } as const
export type Period = (typeof Period)[keyof typeof Period]

/** The dashboard's filter, in the URL (`/dashboard?status=pending&period=week`), so a link reproduces it. */
export const dashboardFilter = z.object({
  status: z.enum(DashboardStatus).default(DashboardStatus.all),
  period: z.enum(Period).default(Period.week),
})

export const dashboardState = defineUrlState(dashboardFilter)

/** The dashboard's path with a filter: what the nav's "Pending orders" opens. */
export const dashboardPath = (filter: Partial<z.infer<typeof dashboardFilter>>) =>
  `/dashboard${dashboardState.write({ ...dashboardState.parse(""), ...filter })}`
