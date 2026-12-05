import { cookies, headers } from "next/headers"
import { cache } from "react"

import { pickLocale } from "../../i18n/negotiate.ts"
import type { NextRequestScope } from "./session.ts"

export type NextLocaleOptions = {
  supported: readonly string[]
  /** When nothing else fits. */
  fallback: string
  /** The cookie that keeps a choice made before sign-in. */
  cookie?: string
  /** The signed-in person's saved language; `undefined` for nobody. Read the session here (`getSession()`). */
  profile?: (request: NextRequestScope) => string | null | undefined | Promise<string | null | undefined>
}

/**
 * The request's language, once per request: the profile's after sign-in; before, the `cookie`, then
 * `Accept-Language`, then `fallback`. Pass it to `LocaleProvider` and `<html lang>`.
 */
export function nextLocale(options: NextLocaleOptions): () => Promise<string> {
  return cache(async () => {
    const request = { cookies: await cookies(), headers: await headers() }
    return pickLocale({
      supported: options.supported,
      fallback: options.fallback,
      profile: await options.profile?.(request),
      chosen: options.cookie === undefined ? undefined : request.cookies.get(options.cookie)?.value,
      acceptLanguage: request.headers.get("accept-language"),
    })
  })
}
