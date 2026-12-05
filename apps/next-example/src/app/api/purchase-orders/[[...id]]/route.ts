import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { purchaseOrders } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(purchaseOrders, {
  service: backend.purchaseOrders,
  session: getSession,
})
