"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

import { requestedLocale, showLocale } from "../../i18n/app-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { Locale } from "../../i18n/locale.ts"

const noSubscription = () => () => {}
const none = () => undefined

/** Makes `locale` the app's language in the browser while mounted; `undefined` registers nothing. */
export function useShowLocale(locale: Locale | undefined): void {
  useEffect(() => (locale ? showLocale(locale) : undefined), [locale])
}

function renderedOnServer(locales: AppLocales, given: string | undefined): Locale {
  const known = given === undefined ? undefined : locales.get(given)
  if (known) return known
  const requested = requestedLocale()
  return (requested === undefined ? undefined : locales.get(requested.code)) ?? locales.default
}

/**
 * `locales`' current language, starting from `given`: the code the server rendered with, so hydration matches. Follows
 * every `set`.
 */
export function useAppLocales(locales: AppLocales | undefined, given: string | undefined): Locale | undefined {
  const [adopted, setAdopted] = useState<string | undefined>()
  if (locales && given !== undefined && adopted !== given) {
    locales.adopt(given)
    setAdopted(given)
  }
  return useSyncExternalStore(
    locales ? locales.subscribe : noSubscription,
    locales ? locales.current : none,
    locales ? () => renderedOnServer(locales, given) : none,
  )
}
