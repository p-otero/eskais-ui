import { ValueType } from "../core/constants.ts"
import { flattenInto } from "./catalog.ts"
import type { Catalog, Locale, MessageValues } from "./define-locale.ts"
import { latestOf } from "./locale-scopes.ts"
import { formatEnglish } from "./plain-message.ts"

/** The language of the call in progress, on a server: the request's. `undefined` outside one. */
export type LocaleResolver = () => Locale | undefined

/** The app's `locales`, as the package reads it. */
export type LocaleSource = {
  current(): Locale
  readonly default: Locale
  get(code: string): Locale | undefined
  fromRequest(request: { headers: { get(name: string): string | null } }): Locale
}

const resolvers: LocaleResolver[] = []
const shown = new Set<{ locale: Locale }>()
const listeners = new Set<() => void>()
let source: LocaleSource | undefined
const englishMessages = new Map<string, string>()
const registered = new WeakSet<Catalog>()

/**
 * The package's English: the parts of its catalog that something showing text has asked for (`englishLocale()` for
 * the records' and actions' texts, each feature's labels for its own), and the keys themselves for the rest. One
 * object either way, so what's keyed by it stays keyed.
 */
export const packageEnglish: Locale = Object.freeze({
  code: "en",
  t: (key: string, values?: MessageValues) => {
    const message = englishMessages.get(key)
    return message === undefined ? key : formatEnglish(message, values)
  },
  has: (key: string) => englishMessages.has(key),
  source: (key: string) => englishMessages.get(key),
})

const byCode = new Map<string, Locale>()

/**
 * A language the app has no catalog for, worded in the package's English as far as it has been asked for. Perf: it
 * brings no catalog; `localeOfCode` does.
 */
export function codeLocale(code: string): Locale {
  const known = byCode.get(code)
  if (known) return known
  const made: Locale = Object.freeze({
    code,
    t: (key: string, values?: MessageValues) => packageEnglish.t(key, values),
    has: (key: string) => packageEnglish.has(key),
    source: (key: string) => packageEnglish.source?.(key),
  })
  byCode.set(code, made)
  return made
}

/** Gives `packageEnglish` a part of the catalog, by its dotted keys; a part counts once. */
export function registerEnglish(part: Catalog): void {
  if (registered.has(part)) return
  registered.add(part)
  flattenInto(part, "", englishMessages)
}

/** The request's language, from the resolvers a server installed; `undefined` outside a request. */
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

/** The app's language when it has said one: a request's, a shown one or the app's `locales` choice. */
export function chosenLocale(): Locale | undefined {
  const chosen = requestedLocale() ?? lastShown() ?? source?.current()
  return chosen && latestOf(chosen)
}

export function currentLocale(): Locale {
  return chosenLocale() ?? packageEnglish
}

/** `locale`, else the app's. */
export function localeOr(locale: Locale | undefined): Locale {
  return locale ?? currentLocale()
}

const englishParts = new WeakMap<Catalog, Locale>()

/** `part` of the package's English catalog as a `Locale`, by its dotted keys. */
export function englishOf(part: Catalog): Locale {
  let made = englishParts.get(part)
  if (!made) {
    const messages = flattenInto(part, "", new Map())
    made = Object.freeze({
      code: "en",
      t: (key: string, values?: MessageValues) => {
        const message = messages.get(key)
        return message === undefined ? key : formatEnglish(message, values)
      },
      has: (key: string) => messages.has(key),
      source: (key: string) => messages.get(key),
    })
    englishParts.set(part, made)
  }
  return made
}

/**
 * One of the package's own texts in `locale` (the app's by default), or in English from `english`, the part of the
 * catalog that holds `key`, so wording it needs no more of the catalog.
 */
export function ownText(english: Catalog, key: string, values?: MessageValues, locale?: Locale): string {
  const words = locale ?? chosenLocale()
  return words?.has(key) === true ? words.t(key, values) : englishOf(english).t(key, values)
}

/** `undefined` when `locale` (the app's when `undefined`) lacks `key`; with no app language, English from `english`. */
export function ownLookup(
  english: Catalog,
  locale: Locale | undefined,
  key: string,
  values?: MessageValues,
): string | undefined {
  const words = locale ?? chosenLocale() ?? englishOf(english)
  return words.has(key) ? words.t(key, values) : undefined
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

/** An app's `locales` register here: the app's language when nothing more specific is known. */
export function setLocaleSource(given: LocaleSource): void {
  source = given
  notify()
}

/** The app's `locales`, once it defined some. */
export function definedLocales(): LocaleSource | undefined {
  return source
}

export function notifyLocale(): void {
  notify()
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resolveLocaleWith(resolve: LocaleResolver): () => void {
  resolvers.push(resolve)
  return () => {
    const index = resolvers.lastIndexOf(resolve)
    if (index !== -1) resolvers.splice(index, 1)
  }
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
    Object.defineProperty(target, key, {
      get: () => words(currentLocale())[key],
      enumerable: true,
      configurable: true,
    })
  return target
}

/** `from` with `members` over it; what follows the app's language in `from` keeps following it. */
export function extendFollowing<V extends object>(from: V, members: Partial<V>): V {
  const made: V = { ...from, ...members }
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(from)))
    if (descriptor.get !== undefined && !Object.hasOwn(members, key)) Object.defineProperty(made, key, descriptor)
  return made
}
