"use server"

import { account } from "../admin/account"
import { saveLocale as saveProfileLocale } from "../admin/profiles"
import { serverBackend } from "../admin/server-backend"
import { isAppLocale } from "./config"

// Spec: `appLocales.set` already keeps the choice in its cookie; signed in, the profile keeps it too.
export async function saveLocale(locale: string) {
  if (!isAppLocale(locale)) return
  const user = await account.read({ backend: serverBackend }).catch(() => null)
  if (user) saveProfileLocale(user.email, locale)
}
