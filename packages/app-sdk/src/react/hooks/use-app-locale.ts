"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"

import { requestedLocale, showLocale } from "../../i18n/current-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { Locale } from "../../i18n/locale.ts"
import { latestOf } from "../../i18n/locale-scopes.ts"

const noSubscription = () => () => {}
const none = () => undefined

/**
 * The rendered language, or the one a `setLocale` just switched to before the next render shows it: text worded in the
 * same event handler (a toast) speaks the new language.
 */
export function useSwitchedLocale(rendered: Locale): { current: () => Locale; switched: (to: Locale) => void } {
  const pending = useRef<{ from: Locale; to: Locale } | undefined>(undefined)
  const current = useCallback(() => {
    const switching = pending.current
    return switching?.from === rendered ? switching.to : rendered
  }, [rendered])
  const switched = useCallback(
    (to: Locale) => {
      pending.current = { from: rendered, to }
    },
    [rendered],
  )
  return { current, switched }
}

/** Makes `locale` the app's language in the browser while mounted; `undefined` registers nothing. */
export function useShowLocale(locale: Locale | undefined): void {
  useEffect(() => (locale ? showLocale(locale) : undefined), [locale])
}

/** `given` with the words it has loaded since, and again after each load. */
export function useLatestLocale(given: Locale): Locale {
  const latest = () => latestOf(given)
  return useSyncExternalStore(given.scopes?.subscribe ?? noSubscription, latest, latest)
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
