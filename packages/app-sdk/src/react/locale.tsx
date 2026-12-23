"use client"

import { createContext, use, useCallback, useMemo, type ReactNode } from "react"

import { isString } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed } from "../core/decision.ts"
import { localeOfCode } from "../i18n/app-locale.ts"
import { languageEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import type { AppLocales } from "../i18n/define-locales.ts"
import { isMessageRef, resolveText, type Locale, type MessageRef, type MessageValues } from "../i18n/locale.ts"
import { useAppLocales, useLatestLocale, useShowLocale, useSwitchedLocale } from "./hooks/use-app-locale.ts"

export type LocaleState = {
  /** A BCP 47 code. */
  code: string
  /** Always a `Locale`: given only a code, the package's English words it and the code formats numbers and dates. */
  locale: Locale
  /** `locale`, or the language `setLocale` just switched to while the next render is pending: for an event handler. */
  current(): Locale
  timeZone: string | undefined
  /** The languages the app ships, for a switcher; the current one alone when it gave none. */
  locales: readonly Locale[]
  /** Switches to another of the app's `locales` without a reload; refused with why for a code it doesn't ship. */
  setLocale(code: string): Decision
}

export const LocaleContext = createContext<LocaleState | null>(null)

export type LocaleProviderProps = {
  /** The code the server resolved for the request (`nextLocale`), or a `Locale`. Default `locales`' current one. */
  locale?: Locale | string
  /** The app's `locales` (`app.locales`): the languages `setLocale` switches between. */
  locales?: AppLocales
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** After `setLocale` switches: save the choice to the profile or a cookie, or refresh server components. */
  onLocaleChange?: (code: string) => void
  children: ReactNode
}

function missingLocale(): never {
  throw new Error("<LocaleProvider> needs a `locale`, or the app's `locales`.")
}

/**
 * The language for `useFormat`, `useText`, `msg()` and every method that words text: the app's. Give it
 * `app.locales` as `locales`, and the code the server resolved as `locale`, so the server and the browser render the
 * same text. A `DataLayer` inside takes this one.
 */
export function LocaleProvider({ locale: given, locales, timeZone, onLocaleChange, children }: LocaleProviderProps) {
  const fromStore = useAppLocales(locales, isString(given) ? given : given?.code)
  const locale = useLatestLocale(
    fromStore ?? (given === undefined ? missingLocale() : isString(given) ? localeOfCode(given) : given),
  )
  const code = locale.code
  const zone = timeZone ?? locale.timeZone
  const available = useMemo(() => (locales ? locales.available() : [locale]), [locales, locale])
  useShowLocale(locale)
  const { current, switched } = useSwitchedLocale(locale)
  const setLocale = useCallback(
    (next: string): Decision => {
      if (next === code) return allowedDecision()
      if (!locales)
        return deniedDecision(ownText({ language: languageEn }, "language.unsupported", { code: next }, locale))
      const answer = locales.set(next)
      if (isAllowed(answer)) {
        switched(locales.current())
        onLocaleChange?.(next)
      }
      return answer
    },
    [code, locale, onLocaleChange, locales, switched],
  )
  const value = useMemo<LocaleState>(
    () => ({ code, locale, current, timeZone: zone, locales: available, setLocale }),
    [code, locale, current, zone, available, setLocale],
  )
  return <LocaleContext value={value}>{children}</LocaleContext>
}

export function useLocale(): LocaleState {
  const value = use(LocaleContext)
  if (!value)
    throw new Error("useLocale, useLocales, useText and useFormat need a <LocaleProvider> or a <DataLayer> above them.")
  return value
}

export type LocalesState = {
  current: Locale
  /** The app's languages, each worded by itself in a switcher (`Intl.DisplayNames`). */
  available: readonly Locale[]
  /** Refused with why for a language the app doesn't ship. */
  set: (code: string) => Decision
}

/** The app's language and the others it ships, for a language switcher. */
export function useLocales(): LocalesState {
  const { locale, locales, setLocale } = useLocale()
  return useMemo(() => ({ current: locale, available: locales, set: setLocale }), [locale, locales, setLocale])
}

/**
 * The app's own words in the nearest language: `t("orders.title")`, `t(msg("orders.count", { count }))`. A key no
 * catalog has prints as the key. Called in an event handler right after `setLocale`, it speaks the new language.
 */
export function useText(): (key: string | MessageRef, values?: MessageValues) => string {
  const { current } = useLocale()
  return useCallback(
    (key: string | MessageRef, values?: MessageValues) => {
      const words = current()
      return isMessageRef(key) ? resolveText(key, words) : words.t(key, values)
    },
    [current],
  )
}
