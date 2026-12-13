import { nextPermissionSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

import { account } from "./account"
import { locale } from "./messages"
import { permissions } from "./permissions"
import { resources } from "./resources"
import { serverBackend } from "./server-backend"

export const signInPath = "/sign-in"

export const { getSession, payload } = nextPermissionSession(permissions, async () => {
  const user = await account.read({ backend: serverBackend })
  return user === null ? undefined : { user, claims: user, locale }
})

export const sessionGuard = nextSessionGuard(getSession, {
  signIn: signInPath,
  home: resources[0].paths.list(),
})
