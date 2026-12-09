import { ValueType } from "../core/constants.ts"
import { catalogEn } from "./catalog-en.ts"
import { defineLocale, type Locale, type MessageValues } from "./define-locale.ts"

/** The language of the call in progress, on a server: the request's. `undefined` outside one. */
export type LocaleResolver = () => Locale | undefined

/** The app's `defineLocales(…)`, as the package reads it. */
export type LocaleSource = {
  current(): Locale
  readonly default: Locale
  get(code: string): Locale | undefined
  fromRequest(request: { headers: { get(name: string): string | null } }): Locale
}

const resolvers: LocaleResolver[] = []
const shown = new Set<{ locale: Locale }>()
const listeners = new Set<() => void>()
const byCode = new Map<string, Locale>()
let source: LocaleSource | undefined
let english: Locale | undefined

/** The package's English catalog. */
export function englishLocale(): Locale {
  english ??= defineLocale("en", { base: catalogEn })
  return english
}

/** A language the app has no catalog for: its code formats numbers and dates, and the words are English. */
export function localeOfCode(code: string): Locale {
  const known = byCode.get(code)
  if (known) return known
  const made = defineLocale(code, { base: englishLocale() })
  byCode.set(code, made)
  return made
}

/** The request's language, or the provider's being rendered, from the resolvers installed; else `undefined`. */
export function requestedLocale(): Locale | undefined {
  for (let index = resolvers.length - 1; index >= 0; index -= 1) {
    const found = resolvers[index]!()
    if (found) return found
  }
  return undefined
}

function lastShown(): Locale | undefined {
  let last: Locale | undefined
  for (const entry of shown) last = entry.locale
  return last
}

function current(): Locale {
  return requestedLocale() ?? lastShown() ?? source?.current() ?? englishLocale()
}

/**
 * The language a server renders with: the request's, or the provider's being rendered, else the app's default. The
 * browser's first render reads the same, so hydration matches what the server sent.
 */
export function serverLocale(): Locale {
  return requestedLocale() ?? source?.default ?? englishLocale()
}

/** One of the package's own texts in `locale` (the app's by default), or in English when its catalog lacks it. */
export function packageText(key: string, values?: MessageValues, locale?: Locale): string {
  const words = localeOr(locale)
  return words.has(key) ? words.t(key, values) : englishLocale().t(key, values)
}

/** `locale`, else the app's. */
export function localeOr(locale: Locale | undefined): Locale {
  return locale ?? current()
}

function notify() {
  for (const listener of listeners) listener()
}

/** What a `LocaleProvider` or a `DataLayer` renders in the browser; the server never shows one. */
export function showLocale(locale: Locale): () => void {
  if (typeof document === ValueType.undefined) return () => {}
  const entry = { locale }
  shown.add(entry)
  notify()
  return () => {
    shown.delete(entry)
    notify()
  }
}

/** `defineLocales` registers its locales here: the app's language when nothing more specific is known. */
export function setLocaleSource(given: LocaleSource): void {
  source = given
  notify()
}

/** The app's `defineLocales(…)`, once it defined one. */
export function definedLocales(): LocaleSource | undefined {
  return source
}

export function notifyLocale(): void {
  notify()
}

/**
 * The app's language for whatever words text without a locale: a server's request (through `resolveWith`, which reads
 * an `AsyncLocalStorage`, never a module variable), the `LocaleProvider` or `DataLayer` a component renders under (on
 * the server too, so a client component's server render words what it hydrates to), the browser's shown one,
 * `defineLocales`' choice, then English. The last resolver installed asks first.
 */
export const appLocale = {
  get: current,
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  },
  resolveWith(resolve: LocaleResolver): () => void {
    resolvers.push(resolve)
    return () => {
      const index = resolvers.lastIndexOf(resolve)
      if (index !== -1) resolvers.splice(index, 1)
    }
  },
}

/** One value per locale, made the first time it's asked for. */
export function perLocale<V>(make: (locale: Locale) => V): (locale: Locale) => V {
  const made = new WeakMap<Locale, V>()
  return (locale) => {
    if (made.has(locale)) return made.get(locale)!
    const fresh = make(locale)
    made.set(locale, fresh)
    return fresh
  }
}

/** Each of `keys` reads `words` in the app's language at the time, so a definition follows a switch. */
export function followAppLocale<V extends object, K extends keyof V>(
  target: V,
  keys: readonly K[],
  words: (locale: Locale) => Pick<V, K>,
): V {
  for (const key of keys)
    Object.defineProperty(target, key, { get: () => words(current())[key], enumerable: true, configurable: true })
  return target
}

/** `from` with `members` over it; what follows the app's language in `from` keeps following it. */
export function extendFollowing<V extends object>(from: V, members: Partial<V>): V {
  const made: V = { ...from, ...members }
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(from)))
    if (descriptor.get !== undefined && !Object.hasOwn(members, key)) Object.defineProperty(made, key, descriptor)
  return made
}
