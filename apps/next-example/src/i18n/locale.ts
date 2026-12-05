import { nextLocale } from "@eskais/app-sdk/next/server"

import { account } from "../admin/account"
import { savedLocale } from "../admin/profiles"
import { serverBackend } from "../admin/server-backend"
import { AppLocale, defaultLocale, localeCookie } from "./config"

// Spec: signed in, the language saved on the profile; signed out, the one chosen in this browser, then the
// browser's `Accept-Language`. The session backend says who is signed in.
export const requestLocale = nextLocale({
  supported: [AppLocale.en, AppLocale.es],
  fallback: defaultLocale,
  cookie: localeCookie,
  profile: async () => {
    const user = await account.read(serverBackend).catch(() => null)
    return user ? savedLocale(user.email) : undefined
  },
})
