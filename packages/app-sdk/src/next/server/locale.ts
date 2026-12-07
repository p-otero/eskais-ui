import { AsyncLocalStorage } from "node:async_hooks"
import { cookies, headers } from "next/headers"
import { cache } from "react"

import { appLocale } from "../../i18n/app-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { Locale } from "../../i18n/locale.ts"
import { pickLocale } from "../../i18n/negotiate.ts"
import type { NextRequestScope } from "./session.ts"

type Profile = (request: NextRequestScope) => string | null | undefined | Promise<string | null | undefined>

export type NextLocalesOptions = {
  /** The app's `defineLocales(…)`: its languages, its cookie and whether it reads `Accept-Language`. */
  locales: AppLocales
  /** The signed-in person's saved language; `undefined` for nobody. Read the session here (`getSession()`). */
  profile?: Profile
}

/** @deprecated Pass the app's `defineLocales(…)` as `locales`. */
export type NextLocaleOptions = {
  supported: readonly string[]
  /** When nothing else fits. */
  fallback: string
  /** The cookie that keeps a choice made before sign-in. */
  cookie?: string
  profile?: Profile
}

const scoped = new AsyncLocalStorage<Locale>()
// Perf: React's `cache` keeps one record per server render, so concurrent requests never share it.
const rendered = cache((): { locale: Locale | undefined } => ({ locale: undefined }))
let installed = false

function install() {
  if (installed) return
  installed = true
  appLocale.resolveWith(() => scoped.getStore() ?? rendered().locale)
}

/**
 * Runs `run` in `locale`: what a route handler or a server action words without a locale (an error, a refusal) is in
 * it, and only for this call, whatever runs at the same time.
 */
export function withLocale<R>(locale: Locale, run: () => R): R {
  install()
  return scoped.run(locale, run)
}

/**
 * The request's language, once per request: the profile's after sign-in; before, the saved cookie, then
 * `Accept-Language`, then the default. With `locales`, it's also the language of everything this request's server
 * components word without a locale. Pass it to `LocaleProvider` and `<html lang>`.
 */
export function nextLocale(options: NextLocalesOptions | NextLocaleOptions): () => Promise<string> {
  return cache(async () => {
    const request = { cookies: await cookies(), headers: await headers() }
    const profile = await options.profile?.(request)
    if ("locales" in options) {
      install()
      const locale = options.locales.fromRequest({ ...request, profile })
      rendered().locale = locale
      return locale.code
    }
    return pickLocale({
      supported: options.supported,
      fallback: options.fallback,
      profile,
      chosen: options.cookie === undefined ? undefined : request.cookies.get(options.cookie)?.value,
      acceptLanguage: request.headers.get("accept-language"),
    })
  })
}
