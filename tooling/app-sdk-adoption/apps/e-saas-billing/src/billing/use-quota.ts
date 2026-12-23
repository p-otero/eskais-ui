import { useResource, useResourceCount } from "@eskais/app-sdk/react"

import { plans } from "./plans"
import { currentSubscription, members, projects, subscriptions } from "./resources"

export type Usage = { used: number; limit: number; left: number }

const usage = (used: number, limit: number): Usage => ({ used, limit, left: Math.max(0, limit - used) })

/** The plan's quotas against what the workspace uses, once the subscription and both counts have loaded. */
export function useQuota() {
  const { row: subscription } = useResource(subscriptions, currentSubscription)
  const seats = useResourceCount(members, {})
  const used = useResourceCount(projects, {})
  if (subscription === undefined || seats.count === undefined || used.count === undefined) return undefined
  const plan = plans[subscription.plan]
  return { subscription, seats: usage(seats.count, plan.seats), projects: usage(used.count, plan.projects) }
}
