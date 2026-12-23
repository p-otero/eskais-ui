import { nextSessionGuard } from "@eskais/app-sdk/next/server"
import { cookies } from "next/headers"
import { cache } from "react"

import { account } from "./account"
import { app } from "./app"
import { roleCookie } from "./cookies"
import { isRole, permissionsOf, type User } from "./permissions"
import { serverBackend } from "./server-backend"

export { roleCookie } from "./cookies"

export const signInPath = "/sign-in"

/**
 * The signed-in person, once per request, in the role the role switch chose, with that role's permissions: the layout
 * hands it to the browser, and `GET /api/me` answers it.
 */
export const getUser = cache(async (): Promise<User | null> => {
  const user = await account.read({ backend: serverBackend })
  if (user === null) return null
  const stored = (await cookies()).get(roleCookie)?.value
  const role = isRole(stored) ? stored : user.role
  return { id: user.id, name: user.name, role, permissions: [...permissionsOf[role]] }
})

// Spec: the server decides as the person with the app the browser uses. A refusal is worded in the app's language,
// which on the server is the request's (`requestLocale` in the layout and the pages, `resourceHandler`'s `locale` in
// the route handlers).
export async function getSession() {
  const user = await getUser()
  return user === null ? undefined : app.as(user)
}

export const { requireSession, signInPage } = nextSessionGuard(getSession, { signIn: signInPath, home: "/dashboard" })
