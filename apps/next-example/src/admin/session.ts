import { fromNextIntl } from "@eskais/app-sdk"
import { nextPermissionSession, nextSessionGuard } from "@eskais/app-sdk/next/server"
import { getLocale, getTimeZone, getTranslations } from "next-intl/server"

import { account } from "./account"
import { roleCookie } from "./cookies"
import { isRole, permissions } from "./permissions"
import { serverBackend } from "./server-backend"

export { roleCookie } from "./cookies"

export const signInPath = "/sign-in"

export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const user = await account.read(serverBackend)
  if (user === null) return undefined
  const stored = cookies.get(roleCookie)?.value
  const role = isRole(stored) ? stored : user.role
  const locale = fromNextIntl(await getTranslations("eskais"), {
    locale: await getLocale(),
    timeZone: await getTimeZone(),
  })
  return { user: { id: user.id, name: user.name, role }, claims: { role }, locale }
})

export const { requireSession, signInPage } = nextSessionGuard(getSession, { signIn: signInPath, home: "/dashboard" })
