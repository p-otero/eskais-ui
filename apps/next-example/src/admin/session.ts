import { createSession } from "@eskais/app-sdk"
import { nextSession } from "@eskais/app-sdk/next/server"
import { getTranslations } from "next-intl/server"

import { canFor, Role, type User } from "./permissions"

export const roleCookie = "backoffice-role"

/** The request's user, from its cookie. A real app verifies a signed session cookie or token with its auth library. */
export const getSession = nextSession<User>(async ({ cookies }) => {
  const role = cookies.get(roleCookie)?.value === Role.viewer ? Role.viewer : Role.admin
  const t = await getTranslations("app.permissions")
  const words = { adminOnly: t("adminOnly"), readOnly: t("readOnly") }
  return createSession({ user: { name: "Ana Ruiz", role }, can: canFor(role, words) })
})
