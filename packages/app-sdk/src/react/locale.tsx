"use client"

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react"

import { isFunction, isRecord, isString } from "../core/guards.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import { localeOfCode, packageText } from "../i18n/app-locale.ts"
import type { AppLocales } from "../i18n/define-locales.ts"
import { isMessageRef, resolveText, type Locale, type MessageRef, type MessageValues } from "../i18n/locale.ts"
import { useAppLocales, useShowLocale, useSwitchedLocale } from "./hooks/use-app-locale.ts"

export type LocaleState = {
  /** A BCP 47 code. */
  code: string
  /** Always a `Locale`: given only a code, the package's English words it and the code formats numbers and dates. */
  i18n: Locale
  /** `i18n`, or the language `setLocale` just switched to while the next render is pending: for an event handler. */
  current(): Locale
  timeZone: string | undefined
  /** The languages the app ships, for a switcher; the current one alone when it gave none. */
  locales: readonly Locale[]
  /** Switches to another of the app's `locales` without a reload; refused with why for a code it doesn't ship. */
  setLocale(code: string): Allowed
}

export const LocaleContext = createContext<LocaleState | null>(null)

type LocaleRecord = Readonly<Record<string, Locale>>

export type LocaleProviderProps = {
  /** The code the server resolved for the request (`nextLocale`), or a `Locale`. Default `locales`' current one. */
  locale?: Locale | string
  /** The app's `defineLocales(…)`; a record of a `Locale` per code (`{ en, es }`) still works. */
  locales?: AppLocales | LocaleRecord
  /** Used when the `Locale` carries none. */
  timeZone?: string
  /** After `setLocale` switches: save the choice to the profile or a cookie, or refresh server components. */
  onLocaleChange?: (code: string) => void
  children: ReactNode
}

export function isAppLocales(value: unknown): value is AppLocales {
  return isRecord(value) && isFunction(value.current) && isFunction(value.set) && isFunction(value.available)
}

function localeOf(given: Locale | string, locales: LocaleRecord | undefined): Locale {
  if (!isString(given)) return given
  return locales?.[given] ?? localeOfCode(given)
}

function missingLocale(): never {
  throw new Error("<LocaleProvider> needs a `locale`, or `locales` from defineLocales(…).")
}

const codeOf = (given: Locale | string | undefined) => (given === undefined || isString(given) ? given : given.code)

/**
 * The language for `useFormat`, `useText`, `msg()` and every method that words text: the app's. Give it the app's
 * `defineLocales(…)` as `locales`, and the code the server resolved as `locale`, so the server and the browser
 * render the same text. A `DataLayer` inside takes this one.
 */
export function LocaleProvider({ locale, locales, timeZone, onLocaleChange, children }: LocaleProviderProps) {
  const store = isAppLocales(locales) ? locales : undefined
  const record = isAppLocales(locales) ? undefined : locales
  const fromStore = useAppLocales(store, codeOf(locale))
  const [chosen, setChosen] = useState<{ from: Locale | string | undefined; code: string | undefined }>({
    from: locale,
    code: undefined,
  })
  if (chosen.from !== locale) setChosen({ from: locale, code: undefined })
  const picked = chosen.from === locale && chosen.code !== undefined ? chosen.code : locale
  const i18n = fromStore ?? (picked === undefined ? missingLocale() : localeOf(picked, record))
  const code = i18n.code
  const zone = timeZone ?? i18n.timeZone
  const available = useMemo(
    () => (store ? store.available() : record ? Object.values(record) : [i18n]),
    [store, record, i18n],
  )
  useShowLocale(i18n)
  const { current, switched } = useSwitchedLocale(i18n)
  const setLocale = useCallback(
    (next: string): Allowed => {
      if (next === code) return true
      if (store) {
        const answer = store.set(next)
        if (answer === true) {
          switched(store.current())
          onLocaleChange?.(next)
        }
        return answer
      }
      const chosenLocale = record?.[next]
      if (chosenLocale === undefined) return refuse(packageText("language.unsupported", { code: next }, i18n))
      setChosen({ from: locale, code: next })
      switched(chosenLocale)
      document.documentElement.lang = next
      onLocaleChange?.(next)
      return true
    },
    [code, i18n, locale, onLocaleChange, record, store, switched],
  )
  const value = useMemo<LocaleState>(
    () => ({ code, i18n, current, timeZone: zone, locales: available, setLocale }),
    [code, i18n, current, zone, available, setLocale],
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
  set: (code: string) => Allowed
}

/** The app's language and the others it ships, for a language switcher. */
export function useLocales(): LocalesState {
  const { i18n, locales, setLocale } = useLocale()
  return useMemo(() => ({ current: i18n, available: locales, set: setLocale }), [i18n, locales, setLocale])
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
