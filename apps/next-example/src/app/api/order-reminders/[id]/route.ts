import { ErrorReason } from "@eskais/app-sdk"

import { getSession } from "../../../../admin/session"
import { Op } from "../../../../admin/permissions"
import { problem, reminderCooldownMs, reminderDeliveryMs, work } from "../../../../admin/work-backend"

type Context = { params: Promise<{ id: string }> }

export const dynamic = "force-dynamic"

/** Sends the invoice reminder, at most once a minute per order: sooner is a 429 with `Retry-After`. */
export async function POST(_request: Request, { params }: Context) {
  const session = await getSession()
  const allowed = session?.can(Op.write, { resource: "orders" })
  if (allowed !== true) return problem(403, "Forbidden", { reason: ErrorReason.forbidden })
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

/** Whether the last reminder reached the customer's inbox yet. */
export async function GET(_request: Request, { params }: Context) {
  const sentAt = work.reminders.get(Number((await params).id))
  if (sentAt === undefined) return problem(404, "No reminder was sent.")
  return Response.json({ delivered: Date.now() - sentAt >= reminderDeliveryMs })
}
