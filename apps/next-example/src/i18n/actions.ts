"use server"

import { cookies } from "next/headers"

import { account } from "../admin/account"
import { saveLocale } from "../admin/profiles"
import { serverBackend } from "../admin/server-backend"
import { isAppLocale, localeCookie } from "./config"

const year = 60 * 60 * 24 * 365

export async function chooseLocale(locale: string) {
  if (!isAppLocale(locale)) return
  const jar = await cookies()
  jar.set(localeCookie, locale, { path: "/", maxAge: year, sameSite: "lax" })
  const user = await account.read(serverBackend).catch(() => null)
  if (user) saveLocale(user.email, locale)
}
