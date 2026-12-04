"use server"

import { cookies } from "next/headers"

import { roleCookie } from "./session"

/** Ends the demo's session: a real app calls its auth library here (Better Auth's `signOut`, Firebase's). */
export async function signOut() {
  ;(await cookies()).delete(roleCookie)
}
