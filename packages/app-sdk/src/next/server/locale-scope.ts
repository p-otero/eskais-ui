import { AsyncLocalStorage } from "node:async_hooks"

import { appLocale } from "../../i18n/app-locale.ts"
import type { Locale } from "../../i18n/locale.ts"

const scoped = new AsyncLocalStorage<Locale>()
let installed = false

/** The language `withLocale` runs the current call in, or `undefined` outside one. */
export function scopedLocale(): Locale | undefined {
  return scoped.getStore()
}

/**
 * Runs `run` in `locale`: what a route handler or a server action words without a locale (an error, a refusal) is in
 * it, and only for this call, whatever runs at the same time.
 */
export function withLocale<R>(locale: Locale, run: () => R): R {
  if (!installed) {
    installed = true
    appLocale.resolveWith(scopedLocale)
  }
  return scoped.run(locale, run)
}
