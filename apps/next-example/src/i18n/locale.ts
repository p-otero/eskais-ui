import { nextLocale } from "@eskais/app-sdk/next/server"

import { roleCookie } from "../admin/cookies"
import { demoUser, savedLocale } from "../admin/profiles"
import { AppLocale, defaultLocale, localeCookie } from "./config"

// Spec: signed in, the language saved on the profile; signed out, the one chosen in this browser, then the
// browser's `Accept-Language`. The demo is signed in while it has a role cookie.
export const requestLocale = nextLocale({
  supported: [AppLocale.en, AppLocale.es],
  fallback: defaultLocale,
  cookie: localeCookie,
  profile: ({ cookies }) => (cookies.has(roleCookie) ? savedLocale(demoUser) : undefined),
})
