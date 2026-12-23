import { catalogEn } from "./catalog-en.ts"
import {
  codeLocale,
  currentLocale,
  definedLocales,
  packageEnglish,
  registerEnglish,
  requestedLocale,
  resolveLocaleWith,
  subscribeLocale,
  type LocaleResolver,
} from "./current-locale.ts"
import type { Locale } from "./define-locale.ts"

export {
  definedLocales,
  extendFollowing,
  followAppLocale,
  notifyLocale,
  perLocale,
  requestedLocale,
  setLocaleSource,
  showLocale,
  type LocaleResolver,
  type LocaleSource,
} from "./current-locale.ts"

/**
 * The package's English catalog: the records' and actions' texts, and each feature's once its labels are asked for.
 * Perf: what shows text (a block, a hook, the app's `locales`, `appLocale`) asks for it, and a primitive alone words
 * its refusals from the part of the catalog it needs, so it ships without the rest.
 */
export function englishLocale(): Locale {
  registerEnglish(catalogEn)
  return packageEnglish
}

/** Keys of the package's catalog an app words by meaning (`std`): using them brings the whole English catalog. */
export function packageKeys<Keys extends { [key: string]: Key }, Key extends string>(keys: Keys): Readonly<Keys> {
  englishLocale()
  return Object.freeze(keys)
}

/** A language the app has no catalog for: its code formats numbers and dates, and the words are English. */
export function localeOfCode(code: string): Locale {
  englishLocale()
  return codeLocale(code)
}

/**
 * The language a server renders with when no provider gives one: the request's, else the app's default. The browser's
 * first render reads the same, so hydration matches what the server sent.
 */
export function serverLocale(): Locale {
  return requestedLocale() ?? definedLocales()?.default ?? englishLocale()
}

/** `locale`, else the app's, with the records' English under it. */
export function localeOr(locale: Locale | undefined): Locale {
  return locale ?? current()
}

function current(): Locale {
  englishLocale()
  return currentLocale()
}

/**
 * The app's language for whatever words text without a locale: a server's request (through `resolveWith`, which reads
 * an `AsyncLocalStorage`, never a module variable), the browser's `LocaleProvider` or `DataLayer`, the app's
 * `locales` choice, then English. The last resolver installed asks first. A client component's server render has no request
 * scope: it words through the hooks (`useLocale`, `useLocalized`) or passes the locale.
 */
export const appLocale = {
  get: current,
  subscribe(listener: () => void): () => void {
    return subscribeLocale(listener)
  },
  resolveWith(resolve: LocaleResolver): () => void {
    return resolveLocaleWith(resolve)
  },
}
