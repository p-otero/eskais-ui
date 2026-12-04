import { ErrorReason } from "@eskais/app-sdk"

import { leaseMs, problem, work } from "../../../../admin/work-backend"

type Context = { params: Promise<{ id: string }> }

export const dynamic = "force-dynamic"

const tokenOf = (request: Request) => request.headers.get("x-lease-token") ?? undefined

const taken = () => problem(409, "Someone else is handling this order.", { reason: ErrorReason.conflict })

/** Takes the order for this tab, unless another holds it. */
export async function POST(_request: Request, { params }: Context) {
  const id = Number((await params).id)
  const now = Date.now()
  const held = work.leases.get(id)
  if (held && held.expiresAt > now) return taken()
  const lease = { token: crypto.randomUUID(), expiresAt: now + leaseMs }
  work.leases.set(id, lease)
  return Response.json(lease)
}

/** Extends the holder's lease. */
export async function PATCH(request: Request, { params }: Context) {
  const id = Number((await params).id)
  const held = work.leases.get(id)
  if (!held || held.token !== tokenOf(request) || held.expiresAt <= Date.now()) return taken()
  held.expiresAt = Date.now() + leaseMs
  return Response.json(held)
}

/** Gives it back. */
export async function DELETE(request: Request, { params }: Context) {
  const id = Number((await params).id)
  if (work.leases.get(id)?.token === tokenOf(request)) work.leases.delete(id)
  return new Response(null, { status: 204 })
}
