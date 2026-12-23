import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { purchaseOrders } from "../../../../admin/purchase-orders"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(purchaseOrders, {
  service: backend.purchaseOrders,
  session: getSession,
  locale: requestLocale,
})
