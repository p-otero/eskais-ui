"use server"

import { cookies } from "next/headers"

import { isAppLocale, localeCookie } from "./config"

const year = 60 * 60 * 24 * 365

/** Keeps the reader's language; Next renders the page again with it. */
export async function chooseLocale(locale: string) {
  if (!isAppLocale(locale)) return
  ;(await cookies()).set(localeCookie, locale, { path: "/", maxAge: year, sameSite: "lax" })
}
