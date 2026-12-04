"use server"

import { cookies } from "next/headers"

import { isRole } from "./permissions"
import { roleCookie } from "./session"

/** Signs in as another role, for trying the permissions; Next renders the page again with it. */
export async function chooseRole(role: string) {
  if (!isRole(role)) return
  ;(await cookies()).set(roleCookie, role, { path: "/", sameSite: "lax" })
}
