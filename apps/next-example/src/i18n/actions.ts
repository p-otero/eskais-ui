"use server"

import { cookies } from "next/headers"

import { isAppLocale, localeCookie } from "./config"

const year = 60 * 60 * 24 * 365

export async function chooseLocale(locale: string) {
  if (!isAppLocale(locale)) return
  ;(await cookies()).set(localeCookie, locale, { path: "/", maxAge: year, sameSite: "lax" })
}
