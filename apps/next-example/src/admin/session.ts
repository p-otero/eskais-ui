import { fromNextIntl } from "@eskais/app-sdk"
import { nextPermissionSession } from "@eskais/app-sdk/next/server"
import { getLocale, getTimeZone, getTranslations } from "next-intl/server"

import { roleCookie } from "./cookies"
import { isRole, permissions, Role } from "./permissions"

export { roleCookie } from "./cookies"

export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const stored = cookies.get(roleCookie)?.value
  const role = isRole(stored) ? stored : Role.admin
  const locale = fromNextIntl(await getTranslations("eskais"), {
    locale: await getLocale(),
    timeZone: await getTimeZone(),
  })
  return { user: { name: "Ana Ruiz", role }, claims: { role }, locale }
})
