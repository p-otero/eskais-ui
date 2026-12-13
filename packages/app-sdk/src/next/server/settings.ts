import { cookies } from "next/headers"

import type { CookieReader } from "../../preferences/cookie.ts"

export type CookieSettings = {
  readonly id: string
  fromCookies(cookies: CookieReader): unknown
}

/** Reads the request's cookies, by settings id; settings stored elsewhere than cookies read as their defaults. */
export async function readSettings(...settings: readonly CookieSettings[]): Promise<Record<string, unknown>> {
  const jar = await cookies()
  return Object.fromEntries(settings.map((entry) => [entry.id, entry.fromCookies(jar)]))
}
