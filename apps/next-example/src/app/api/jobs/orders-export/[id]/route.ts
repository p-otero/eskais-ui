import { exportStatus, problem, work } from "../../../../../admin/work-backend"

type Context = { params: Promise<{ id: string }> }

export const dynamic = "force-dynamic"

export async function GET(_request: Request, { params }: Context) {
  const status = exportStatus((await params).id)
  return status ? Response.json(status) : problem(404, "No such export.")
}

export async function DELETE(_request: Request, { params }: Context) {
  const run = work.exports.get((await params).id)
  if (!run) return problem(404, "No such export.")
  run.cancelled = true
  return new Response(null, { status: 204 })
}
