import { fromNextIntl } from "@eskais/app-sdk"
import { nextPermissionSession } from "@eskais/app-sdk/next/server"
import { getLocale, getTimeZone, getTranslations } from "next-intl/server"

import { isRole, permissions, Role } from "./permissions"

export const roleCookie = "backoffice-role"

/**
 * The request's user and claims, from its cookie, once per request: `getSession` for pages and route handlers,
 * `payload` for the layout to hand the browser. A real app verifies a signed session cookie or token with its auth
 * library and reads the role (or the grants its backend sends) from it.
 */
export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const stored = cookies.get(roleCookie)?.value
  const role = isRole(stored) ? stored : Role.admin
  const locale = fromNextIntl(await getTranslations("eskais"), {
    locale: await getLocale(),
    timeZone: await getTimeZone(),
  })
  return { user: { name: "Ana Ruiz", role }, claims: { role }, locale }
})
