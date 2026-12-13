import { backendCalls } from "../../../admin/backend"

// Spec: the example's call counter for `tooling/next-check.mjs`; GET reads it, DELETE starts again.
export const dynamic = "force-dynamic"

export function GET() {
  return Response.json(Object.fromEntries(backendCalls))
}

export function DELETE() {
  backendCalls.clear()
  return new Response(null, { status: 204 })
}
