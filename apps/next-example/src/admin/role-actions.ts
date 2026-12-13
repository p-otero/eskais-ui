"use server"

import { cookies } from "next/headers"

import { isRole } from "./permissions"
import { roleCookie } from "./session"

export async function chooseRole(role: string) {
  if (!isRole(role)) return
  ;(await cookies()).set(roleCookie, role, { path: "/", sameSite: "lax" })
}
