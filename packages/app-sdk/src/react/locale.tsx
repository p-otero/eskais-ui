"use client"

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react"

import { isString } from "../core/guards.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { isMessageRef, resolveText, type Locale, type MessageRef, type MessageValues } from "../i18n/locale.ts"

export type LocaleState = {
  /** A BCP 47 code. */
  code: string
  /** `undefined` when only a code was given: numbers and dates format, messages show their keys. */
  i18n: Locale | undefined
  timeZone: string | undefined
  /** Switches to another of the provider's `locales` without a reload; refused for a code it has no catalog for. */
  setLocale(code: string): Allowed
}

export const LocaleContext = createContext<LocaleState | null>(null)

export type LocaleProviderProps = {
  /** The code the server resolved for the request (`nextLocale`), or a `Locale`. */
  locale: Locale | string
  /** The `Locale` for each code the app ships: `{ en, es }`. */
  locales?: Readonly<Record<string, Locale>>
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** After `setLocale` switches: save the choice to the profile or a cookie, or refresh server components. */
  onLocaleChange?: (code: string) => void
  children: ReactNode
}

function localeOf(given: Locale | string, locales: Readonly<Record<string, Locale>> | undefined) {
  if (!isString(given)) return { code: given.code, i18n: given }
  return { code: given, i18n: locales?.[given] }
}

/**
 * The language for `useFormat`, `useText` and `msg()`, without a `DataLayer`: a signed-out page, or an app that uses
 * App SDK only for its words. A `DataLayer` inside without a `locale` of its own takes this one. The server and the
 * browser render with the same `locale`, so text matches on hydration.
 */
export function LocaleProvider({ locale, locales, timeZone, onLocaleChange, children }: LocaleProviderProps) {
  const [chosen, setChosen] = useState<{ from: Locale | string; code: string | undefined }>({
    from: locale,
    code: undefined,
  })
  if (chosen.from !== locale) setChosen({ from: locale, code: undefined })
  const current = chosen.from === locale && chosen.code !== undefined ? chosen.code : locale
  const { code, i18n } = localeOf(current, locales)
  const zone = timeZone ?? i18n?.timeZone
  const setLocale = useCallback(
    (next: string): Allowed => {
      if (next === code) return true
      if (locales?.[next] === undefined) return refuse(`there's no catalog for ${next}`)
      setChosen({ from: locale, code: next })
      document.documentElement.lang = next
      onLocaleChange?.(next)
      return true
    },
    [code, locale, locales, onLocaleChange],
  )
  const value = useMemo<LocaleState>(() => ({ code, i18n, timeZone: zone, setLocale }), [code, i18n, zone, setLocale])
  return <LocaleContext value={value}>{children}</LocaleContext>
}

export function useLocale(): LocaleState {
  const value = use(LocaleContext)
  if (!value) throw new Error("useLocale, useText and useFormat need a <LocaleProvider> or a <DataLayer> above them.")
  return value
}

/**
 * The app's own words in the nearest language: `t("orders.title")`, `t(msg("orders.count", { count }))`. A key no
 * catalog has prints as the key.
 */
export function useText(): (key: string | MessageRef, values?: MessageValues) => string {
  const { i18n } = useLocale()
  return useCallback(
    (key: string | MessageRef, values?: MessageValues) =>
      isMessageRef(key) ? resolveText(key, i18n) : (i18n?.t(key, values) ?? key),
    [i18n],
  )
}
