import { DecisionKind, ErrorReason, ResourceAction } from "@eskais/app-sdk"

import { getSession } from "../../../../admin/session"
import { orders } from "../../../../admin/resources"
import { problem, reminderCooldownMs, reminderDeliveryMs, work } from "../../../../admin/work-backend"

type Context = { params: Promise<{ id: string }> }

export const dynamic = "force-dynamic"

export async function POST(_request: Request, { params }: Context) {
  const session = await getSession()
  if (session?.check([ResourceAction.update, orders]).kind !== DecisionKind.allowed)
    return problem(403, "Forbidden", { reason: ErrorReason.forbidden })
  const id = Number((await params).id)
  const now = Date.now()
  const sentAt = work.reminders.get(id)
  if (sentAt !== undefined && now - sentAt < reminderCooldownMs) {
    const seconds = Math.ceil((sentAt + reminderCooldownMs - now) / 1000)
    return problem(
      429,
      "A reminder was sent a moment ago.",
      { reason: ErrorReason.rateLimited },
      {
        "retry-after": String(seconds),
      },
    )
  }
  work.reminders.set(id, now)
  return Response.json({ sentAt: now, nextAvailableAt: now + reminderCooldownMs })
}

export async function GET(_request: Request, { params }: Context) {
  const sentAt = work.reminders.get(Number((await params).id))
  if (sentAt === undefined) return problem(404, "No reminder was sent.")
  return Response.json({ delivered: Date.now() - sentAt >= reminderDeliveryMs })
}
