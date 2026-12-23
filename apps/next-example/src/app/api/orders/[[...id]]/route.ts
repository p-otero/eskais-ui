import { msg, resolveText } from "@eskais/app-sdk"
import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { approvalLimit, Permission } from "../../../../admin/permissions"
import { orderAssignee, orders } from "../../../../admin/resources"
import { orderStatus } from "../../../../admin/schemas"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

type Context = { params: Promise<{ id?: string[] }> }

// Spec: the list's filter says `assigneeId=me` or `assigneeId=none`; the backend stores ids, so the session's user
// and `null` take their place before it reads.
const service = {
  ...backend.orders,
  list: (...[query, context]: Parameters<typeof backend.orders.list>) =>
    backend.orders.list({ ...query, filter: orderAssignee.filterFor(query.filter, context.session) }, context),
  count: (...[filter, context]: Parameters<NonNullable<typeof backend.orders.count>>) =>
    backend.orders.count!(orderAssignee.filterFor(filter, context.session), context),
}

const handler = resourceHandler(orders, {
  service,
  session: getSession,
  locale: requestLocale,
  requireSignIn: true,
})

export const { GET, POST, PUT, DELETE } = handler

async function approvesOverLimit(request: Request, { params }: Context) {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined)
  if (typeof body !== "object" || body === null || !("status" in body) || body.status !== orderStatus.values.paid)
    return false
  const session = await getSession()
  if (session === undefined || session.has(Permission.ordersApproveAnyTotal)) return false
  const id = Number((await params).id?.[0])
  const order = Number.isInteger(id) ? await backend.orders.get(id, { signal: request.signal }) : undefined
  return order !== undefined && order.total > approvalLimit
}

// Spec: a manager's approval of an order over `approvalLimit` waits for an administrator. The backend takes it and
// answers 202 with the reason, which the action's result reads as `pending`.
export async function PATCH(request: Request, context: Context) {
  if (!(await approvesOverLimit(request, context))) return handler.PATCH(request, context)
  await requestLocale()
  const reason = resolveText(msg("permissions.overLimit", { limit: approvalLimit }))
  return Response.json({ reason }, { status: 202 })
}
