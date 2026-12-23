import { DecisionKind, ErrorReason, ResourceAction } from "@eskais/app-sdk"

import { backend } from "../../../../admin/backend"
import { orders } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { problem } from "../../../../admin/work-backend"

type Context = { params: Promise<{ id: string }> }

const shortestReason = 10

declare global {
  var refunded: Map<number, number> | undefined
}

const refunded = (globalThis.refunded ??= new Map<number, number>())

// Spec: a refund is a write that isn't a create or an update. A 422 names each field with a code and the values its
// message needs, as `{ field, code, message, params }`, so the form words it in the reader's language.
export async function POST(request: Request, { params }: Context) {
  const session = await getSession()
  if (session?.check([ResourceAction.update, orders]).kind !== DecisionKind.allowed)
    return problem(403, "Forbidden", { reason: ErrorReason.forbidden })
  const id = Number((await params).id)
  const order = Number.isInteger(id) ? await backend.orders.get(id, { signal: request.signal }) : undefined
  if (!order) return problem(404, "No such order.")
  const body: unknown = await request.json()
  const input = typeof body === "object" && body !== null ? body : {}
  const amount = "amount" in input ? Number(input.amount) : Number.NaN
  const reason = "reason" in input && typeof input.reason === "string" ? input.reason.trim() : ""
  const left = order.total - (refunded.get(id) ?? 0)
  const errors = [
    ...(Number.isFinite(amount) && amount > 0 && amount <= left
      ? []
      : [{ field: "amount", code: "exceeds_refundable", message: "Too much.", params: { max: left } }]),
    ...(reason.length >= shortestReason
      ? []
      : [{ field: "reason", code: "min_length", message: "Too short.", params: { min: shortestReason } }]),
  ]
  if (errors.length > 0) return problem(422, "Validation failed.", { code: "validation_failed", errors })
  refunded.set(id, (refunded.get(id) ?? 0) + amount)
  return Response.json({ amount, left: left - amount }, { status: 201 })
}
