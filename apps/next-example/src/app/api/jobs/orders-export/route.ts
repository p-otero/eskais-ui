import { DecisionKind, ErrorReason, ResourceAction } from "@eskais/app-sdk"

import { backend } from "../../../../admin/backend"
import { orders } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { problem, work } from "../../../../admin/work-backend"

export async function POST(request: Request) {
  const session = await getSession()
  if (session?.check([ResourceAction.export, orders]).kind !== DecisionKind.allowed)
    return problem(403, "Forbidden", { reason: ErrorReason.forbidden })
  const body: unknown = await request.json().catch(() => ({}))
  const ids = typeof body === "object" && body !== null && "ids" in body && Array.isArray(body.ids) ? body.ids : []
  const total = (
    await backend.orders.list({ filter: {}, sort: [], size: 1, position: { page: 1 } }, { signal: request.signal })
  ).total
  const id = crypto.randomUUID()
  work.exports.set(id, { startedAt: Date.now(), rows: ids.length > 0 ? ids.length : (total ?? 0), cancelled: false })
  return Response.json({ id }, { status: 202 })
}
