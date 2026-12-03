import { createSession } from "@eskais/app-sdk"
import { nextSession } from "@eskais/app-sdk/next/server"

import { canFor, Role, type User } from "./permissions"

export const roleCookie = "backoffice-role"

/** The request's user, from its cookie. A real app verifies a signed session cookie or token with its auth library. */
export const getSession = nextSession<User>(({ cookies }) => {
  const role = cookies.get(roleCookie)?.value === Role.viewer ? Role.viewer : Role.admin
  return createSession({ user: { name: "Ana Ruiz", role }, can: canFor(role) })
})
