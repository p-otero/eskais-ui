import { nextLocale } from "@eskais/app-sdk/next/server"

import { account } from "../admin/account"
import { savedLocale } from "../admin/profiles"
import { serverBackend } from "../admin/server-backend"
import { appLocales } from "./locales"

// Spec: signed in, the language saved on the profile; signed out, the one chosen in this browser, then the
// browser's `Accept-Language`. The session backend says who is signed in. Awaiting it also makes it the language
// of every App SDK text this request's server components word.
export const requestLocale = nextLocale({
  locales: appLocales,
  profile: async () => {
    const user = await account.read({ backend: serverBackend }).catch(() => null)
    return user ? savedLocale(user.email) : undefined
  },
})
