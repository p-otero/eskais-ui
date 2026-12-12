import { createSession } from "@eskais/app-sdk"
import { nextSession, nextSessionGuard } from "@eskais/app-sdk/next/server"

import { account } from "./account"
import { resources } from "./resources"
import { serverBackend } from "./server-backend"

export const signInPath = "/sign-in"

export const getSession = nextSession(async () => {
  const user = await account.read({ backend: serverBackend })
  return user === null ? undefined : createSession({ user })
})

export const sessionGuard = nextSessionGuard(getSession, {
  signIn: signInPath,
  home: resources[0].paths.list(),
})
