import { DecisionKind, ResourceAction } from "@eskais/app-sdk"
import { isRecord } from "@eskais/app-sdk/blocks"

import { backend } from "../../../../admin/backend"
import { importProducts } from "../../../../admin/product-import-backend"
import { products } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"

export async function POST(request: Request) {
  const session = await getSession()
  const allowed = products.check(ResourceAction.import, undefined, { session, notAllowed: "Not allowed." })
  if (allowed.kind !== DecisionKind.allowed) return Response.json({ message: allowed.reason }, { status: 403 })
  const body: unknown = await request.json()
  const rows: unknown = isRecord(body) ? body.rows : undefined
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "true"
  const answer = await importProducts(backend.products, Array.isArray(rows) ? rows : [], dryRun, {
    signal: request.signal,
    session,
  })
  return Response.json(answer.body, { status: answer.status })
}
