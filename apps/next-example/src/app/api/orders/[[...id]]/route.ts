import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { orderAssignee, orders } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

// Spec: the list's filter says `assigneeId=me` or `assigneeId=none`; the backend stores ids, so the session's user
// and `null` take their place before it reads.
const service = {
  ...backend.orders,
  list: (...[query, context]: Parameters<typeof backend.orders.list>) =>
    backend.orders.list({ ...query, filter: orderAssignee.filterFor(query.filter, context.session) }, context),
  count: (...[filter, context]: Parameters<NonNullable<typeof backend.orders.count>>) =>
    backend.orders.count!(orderAssignee.filterFor(filter, context.session), context),
}

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orders, {
  service,
  session: getSession,
  locale: requestLocale,
  requireSignIn: true,
})
