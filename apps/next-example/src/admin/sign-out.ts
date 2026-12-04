"use server"

import { cookies } from "next/headers"

import { roleCookie } from "./session"

export async function signOut() {
  ;(await cookies()).delete(roleCookie)
}
