import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { orders } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orders, {
  service: backend.orders,
  session: getSession,
  requireSignIn: true,
})
