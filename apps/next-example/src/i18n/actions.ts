"use server"

import { cookies } from "next/headers"

import { roleCookie } from "../admin/cookies"
import { demoUser, saveLocale } from "../admin/profiles"
import { isAppLocale, localeCookie } from "./config"

const year = 60 * 60 * 24 * 365

export async function chooseLocale(locale: string) {
  if (!isAppLocale(locale)) return
  const jar = await cookies()
  jar.set(localeCookie, locale, { path: "/", maxAge: year, sameSite: "lax" })
  if (jar.has(roleCookie)) saveLocale(demoUser, locale)
}
