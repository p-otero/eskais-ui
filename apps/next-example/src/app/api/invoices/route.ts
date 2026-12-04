import { ErrorReason, ResourceAction } from "@eskais/app-sdk"

import { backend } from "../../../admin/backend"
import { getSession } from "../../../admin/session"

declare global {
  var invoiceNumber: number | undefined
}

// Spec: the server checks what the capability checks in the browser, so a hidden button and a refused request agree.
export async function POST(request: Request) {
  const session = await getSession()
  const allowed = session?.can(ResourceAction.update, { resource: "customers" })
  if (allowed !== true) return Response.json({ reason: ErrorReason.forbidden }, { status: 403 })
  const body: unknown = await request.json()
  const id = typeof body === "object" && body !== null && "customerId" in body ? Number(body.customerId) : Number.NaN
  const customer = Number.isInteger(id) ? await backend.customers.get(id, { signal: request.signal }) : undefined
  if (!customer?.taxId)
    return Response.json({ reason: ErrorReason.validation, message: "The customer has no tax id." }, { status: 422 })
  globalThis.invoiceNumber = (globalThis.invoiceNumber ?? 0) + 1
  return Response.json({ number: `INV-${String(globalThis.invoiceNumber).padStart(5, "0")}` }, { status: 201 })
}
