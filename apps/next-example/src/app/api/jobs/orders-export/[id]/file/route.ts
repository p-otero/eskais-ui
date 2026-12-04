import { backend } from "../../../../../../admin/backend"
import { exportStatus, problem } from "../../../../../../admin/work-backend"
import { JobState } from "@eskais/app-sdk"

type Context = { params: Promise<{ id: string }> }

const cell = (value: unknown) => `"${String(value).replaceAll('"', '""')}"`

/** The finished export as CSV. */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params
  if (exportStatus(id)?.state !== JobState.done) return problem(409, "The export isn't ready.")
  const page = await backend.orders.list(
    { filter: {}, sort: [], size: 500, position: { page: 1 } },
    { signal: request.signal },
  )
  const lines = page.items.map((order) => [order.number, order.status, order.total, order.placedAt].map(cell).join(","))
  return new Response(["number,status,total,placedAt", ...lines].join("\n"), {
    headers: { "content-type": "text/csv", "content-disposition": `attachment; filename="orders-${id}.csv"` },
  })
}
