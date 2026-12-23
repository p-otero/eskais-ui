import { DecisionKind, ErrorReason, ResourceAction } from "@eskais/app-sdk"

import { backend } from "../../../admin/backend"
import { customers } from "../../../admin/resources"
import { getSession } from "../../../admin/session"

declare global {
  var invoiceNumber: number | undefined
}

export async function POST(request: Request) {
  const session = await getSession()
  if (session?.check([ResourceAction.update, customers]).kind !== DecisionKind.allowed)
    return Response.json({ reason: ErrorReason.forbidden }, { status: 403 })
  const body: unknown = await request.json()
  const id = typeof body === "object" && body !== null && "customerId" in body ? Number(body.customerId) : Number.NaN
  const customer = Number.isInteger(id) ? await backend.customers.get(id, { signal: request.signal }) : undefined
  if (!customer?.taxId)
    return Response.json({ reason: ErrorReason.validation, message: "The customer has no tax id." }, { status: 422 })
  globalThis.invoiceNumber = (globalThis.invoiceNumber ?? 0) + 1
  return Response.json({ number: `INV-${String(globalThis.invoiceNumber).padStart(5, "0")}` }, { status: 201 })
}
