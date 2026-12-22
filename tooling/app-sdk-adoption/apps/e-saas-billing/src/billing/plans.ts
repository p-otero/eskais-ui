import { defineValues } from "@eskais/app-sdk"

export const planValues = defineValues({ free: "Free", team: "Team", business: "Business" })
export type PlanId = keyof typeof planValues.values

export type Plan = { seats: number; projects: number; monthly: number }

/** Each plan's quotas and its monthly price in cents. */
export const plans: Readonly<Record<PlanId, Plan>> = {
  free: { seats: 3, projects: 2, monthly: 0 },
  team: { seats: 10, projects: 20, monthly: 4900 },
  business: { seats: 50, projects: 200, monthly: 19_900 },
}
