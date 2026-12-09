import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { orderLines } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(orderLines, {
  service: backend.orderLines,
  session: getSession,
  locale: requestLocale,
  requireSignIn: true,
})
