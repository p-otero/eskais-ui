import { nextPermissionSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

import { account } from "./account"
import { roleCookie } from "./cookies"
import { isRole, permissions } from "./permissions"
import { serverBackend } from "./server-backend"

export { roleCookie } from "./cookies"

export const signInPath = "/sign-in"

// Spec: the session words its refusals in the app's language, which on the server is the request's (`requestLocale`
// in the layout and the pages, `resourceHandler`'s `locale` in the route handlers).
export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const user = await account.read({ backend: serverBackend })
  if (user === null) return undefined
  const stored = cookies.get(roleCookie)?.value
  const role = isRole(stored) ? stored : user.role
  return { user: { id: user.id, name: user.name, role }, claims: { role } }
})

export const { requireSession, signInPage } = nextSessionGuard(getSession, { signIn: signInPath, home: "/dashboard" })
