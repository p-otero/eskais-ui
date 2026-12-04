import { cookies } from "next/headers"

import type { CookieReader } from "../../preferences/cookie.ts"

/** Settings a server can read from the request: `defineSettings` with `storage: cookiePreferences()`. */
export type CookieSettings = { readonly key: string; fromCookies(cookies: CookieReader): unknown }

/**
 * The request's settings, read from its cookies, by key: hand them to `SettingsHydration` in a layout, so the first
 * render (and a server component reading one) shows the chosen values. Settings stored elsewhere read as defaults.
 */
export async function readSettings(...settings: readonly CookieSettings[]): Promise<Record<string, unknown>> {
  const jar = await cookies()
  return Object.fromEntries(settings.map((entry) => [entry.key, entry.fromCookies(jar)]))
}
