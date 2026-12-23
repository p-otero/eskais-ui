import { nextSessionGuard } from "@eskais/app-sdk/next/server"
import { cache } from "react"

import { account, type Account } from "./account"
import { app } from "./app"
import { resources } from "./resources"
import { serverBackend } from "./server-backend"

export const signInPath = "/sign-in"

/** The signed-in account, once per request: the layout hands it to the browser. */
export const getUser = cache((): Promise<Account | null> => account.read({ backend: serverBackend }))

/** The server decides as the signed-in account with the app the browser uses. */
export async function getSession() {
  const user = await getUser()
  return user === null ? undefined : app.as(user)
}

export const sessionGuard = nextSessionGuard(getSession, {
  signIn: signInPath,
  home: resources[0].paths.list(),
})
