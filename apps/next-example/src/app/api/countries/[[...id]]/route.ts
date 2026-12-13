import { resourceHandler } from "@eskais/app-sdk/next/server"

import { backend } from "../../../../admin/backend"
import { countries } from "../../../../admin/resources"
import { getSession } from "../../../../admin/session"
import { requestLocale } from "../../../../i18n/locale"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(countries, {
  service: backend.countries,
  session: getSession,
  locale: requestLocale,
  requireSignIn: true,
})
