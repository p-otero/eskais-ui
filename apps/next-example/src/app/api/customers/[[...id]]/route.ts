import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { customers } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(customers, {
  service: backend.customers,
  session: getSession,
  locale: requestLocale,
  requireSignIn: true,
})
