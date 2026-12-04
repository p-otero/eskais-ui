import { cookies } from "next/headers"

import type { CookieReader } from "../../preferences/cookie.ts"

export type CookieSettings = { readonly key: string; fromCookies(cookies: CookieReader): unknown }

/** Reads the request's cookies, by settings key; settings stored elsewhere than cookies read as their defaults. */
export async function readSettings(...settings: readonly CookieSettings[]): Promise<Record<string, unknown>> {
  const jar = await cookies()
  return Object.fromEntries(settings.map((entry) => [entry.key, entry.fromCookies(jar)]))
}
