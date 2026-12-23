import { ValueType } from "../core/constants.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision } from "../core/decision.ts"
import type { PreferencesStore } from "../preferences/stores.ts"
import { languageEn } from "./catalog-en-parts.ts"
import { codeLocale, notifyLocale, ownText, requestedLocale, setLocaleSource } from "./current-locale.ts"
import type { Locale } from "./locale.ts"
import { latestOf, shownWords } from "./locale-scopes.ts"
import { negotiateLocale, pickLocale } from "./negotiate.ts"

const english = { language: languageEn }

/** Where a choice outlives the page: a cookie the server reads too, or a preferences store. */
export type LocalePersist =
  | { cookie: string; /** In seconds. Default a year. */ maxAge?: number; path?: string }
  | { store: PreferencesStore; /** Default `locale`. */ key?: string }

/** How a person's language is chosen and kept, beside the languages the app ships. */
export type LocaleChoice = {
  /** Read `Accept-Language` (`fromRequest`) and the browser's languages before falling back to the default. Default `true`. */
  detect?: boolean
  persist?: LocalePersist
  /** After `set` switches: save it to the profile, or refresh server components. */
  onChange?: (locale: Locale) => void
}

export type LocalesOptions = LocaleChoice & {
  /** The languages the app ships: a `Locale`, or a code worded by the package's English. */
  locales: readonly (Locale | string)[]
  /** Its code: when nothing else fits. */
  default: string
}

type HeaderReader = { get(name: string): string | null }
type CookieReader = { get(name: string): { value: string } | undefined }

/** What a server knows of the request: its headers, its cookies (Next.js's `await cookies()`), the profile's language. */
export type LocaleRequest =
  | HeaderReader
  | CookieReader
  | {
      headers?: HeaderReader | undefined
      cookies?: CookieReader | undefined
      /** The signed-in person's saved language: it wins over the cookie and `Accept-Language`. */
      profile?: string | null | undefined
    }

export type AppLocales = {
  /** The request's language on a server; in the browser, the one chosen, saved or detected, else `default`. */
  current(): Locale
  /**
   * Switches the app's language without a reload, saves it and calls `onChange`; refused with why otherwise. A language
   * whose words load by scope (`defineLocale`'s `words`) shows once it has those of what's on the page.
   */
  set(code: string): Decision
  available(): readonly Locale[]
  /** The locale for `code`, or the closest of the app's (`es-MX` gets `es`); `undefined` when none fits. */
  get(code: string): Locale | undefined
  readonly default: Locale
  /** The codes the app ships, for `negotiateLocale`. */
  readonly codes: readonly string[]
  subscribe(listener: () => void): () => void
  /** The language for a request: the profile's, the saved cookie, `Accept-Language` (with `detect`), then `default`. */
  fromRequest(request: LocaleRequest): Locale
  /** The language the server rendered with, so the browser starts in it; it doesn't save or call `onChange`. */
  adopt(code: string): void
}

const year = 31_536_000

const inBrowser = () => typeof document !== ValueType.undefined

function cookieOf(header: string, name: string): string | undefined {
  for (const part of header.split(";")) {
    const at = part.indexOf("=")
    if (at !== -1 && part.slice(0, at).trim() === name) return decodeURIComponent(part.slice(at + 1).trim())
  }
  return undefined
}

function isReader(request: LocaleRequest): request is HeaderReader | CookieReader {
  return isFunction(Reflect.get(request, "get"))
}

function readersOf(request: LocaleRequest): {
  headers: HeaderReader | undefined
  cookies: CookieReader | undefined
  profile: string | null | undefined
} {
  if (!isReader(request)) return { headers: request.headers, cookies: request.cookies, profile: request.profile }
  const read = (name: string): unknown => request.get(name)
  const probe = read("accept-language")
  if (probe === null || isString(probe)) {
    const headers: HeaderReader = {
      get: (name) => {
        const value = read(name)
        return isString(value) ? value : null
      },
    }
    return { headers, cookies: undefined, profile: undefined }
  }
  const cookies: CookieReader = {
    get: (name) => {
      const found = read(name)
      return isRecord(found) && isString(found.value) ? { value: found.value } : undefined
    },
  }
  return { headers: undefined, cookies, profile: undefined }
}

/**
 * An app's languages, built by `defineApp({ locales, localeChoice })`: which it ships, which it falls back to, how it
 * detects and keeps a choice. The `DataLayer` reads them from its `app`, the `LocaleProvider` and `nextLocale` take
 * `app.locales`, and every method that words text speaks the current one without being given a locale.
 */
export function defineLocales(options: LocalesOptions): AppLocales {
  const list = options.locales.map((entry) => (isString(entry) ? codeLocale(entry) : entry))
  const codes = list.map((locale) => locale.code)
  const detect = options.detect ?? true
  const persist = options.persist
  const listeners = new Set<() => void>()
  let chosen: Locale | undefined
  let detected: Locale | undefined
  let switching: Locale | undefined

  const find = (code: string | null | undefined): Locale | undefined => {
    if (code === undefined || code === null || code === "") return undefined
    const found = negotiateLocale(code, codes)
    return found === undefined ? undefined : list.find((locale) => locale.code === found)
  }
  const fallback = find(options.default) ?? list[0] ?? codeLocale(options.default)

  const saved = (): string | undefined => {
    if (!persist || !inBrowser()) return undefined
    if ("cookie" in persist) return cookieOf(document.cookie, persist.cookie)
    const value: unknown = persist.store.get(persist.key ?? "locale")
    if (value instanceof Promise) void value.then(loaded, () => undefined)
    return isString(value) ? value : undefined
  }

  function browserLanguage(): Locale | undefined {
    if (!detect || typeof navigator === ValueType.undefined) return undefined
    for (const language of navigator.languages) {
      const found = find(language)
      if (found) return found
    }
    return undefined
  }

  function save(code: string) {
    if (!persist) return
    if ("cookie" in persist) {
      const maxAge = String(persist.maxAge ?? year)
      document.cookie = `${persist.cookie}=${encodeURIComponent(code)}; Max-Age=${maxAge}; Path=${persist.path ?? "/"}; SameSite=Lax`
      return
    }
    void Promise.resolve(persist.store.set(persist.key ?? "locale", code)).catch(() => undefined)
  }

  function notify() {
    for (const listener of listeners) listener()
    notifyLocale()
  }

  function loaded(value: unknown) {
    const found = isString(value) ? find(value) : undefined
    if (chosen || !found || found === detected) return
    detected = found
    notify()
  }

  function inThisBrowser(): Locale {
    detected ??= find(saved()) ?? browserLanguage() ?? fallback
    return detected
  }

  const current = (): Locale => latestOf(known())

  function known(): Locale {
    const requested = inBrowser() ? undefined : requestedLocale()
    if (requested) return find(requested.code) ?? fallback
    return chosen ?? (inBrowser() ? inThisBrowser() : fallback)
  }

  function show(next: Locale) {
    switching = undefined
    chosen = next
    save(next.code)
    document.documentElement.lang = next.code
    notify()
    options.onChange?.(latestOf(next))
  }

  const locales: AppLocales = {
    current,
    set(code) {
      if (!inBrowser()) return deniedDecision(ownText(english, "language.onServer", {}, current()))
      const next = list.find((locale) => locale.code === code)
      if (!next) return deniedDecision(ownText(english, "language.unsupported", { code }, current()))
      switching = undefined
      if (next === known()) return allowedDecision()
      const words = shownWords(next)
      if (words === undefined) show(next)
      else {
        switching = next
        void words.then(() => {
          if (switching === next) show(next)
        })
      }
      return allowedDecision()
    },
    available: () => (list.some((locale) => locale.scopes !== undefined) ? list.map(latestOf) : list),
    get(code) {
      const found = find(code)
      return found && latestOf(found)
    },
    get default() {
      return latestOf(fallback)
    },
    codes,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    fromRequest(request) {
      const { headers, cookies, profile } = readersOf(request)
      const cookie =
        persist && "cookie" in persist
          ? (cookies?.get(persist.cookie)?.value ?? cookieOf(headers?.get("cookie") ?? "", persist.cookie))
          : undefined
      const code = pickLocale({
        supported: codes,
        fallback: fallback.code,
        profile,
        chosen: cookie,
        acceptLanguage: detect ? headers?.get("accept-language") : undefined,
      })
      return latestOf(find(code) ?? fallback)
    },
    adopt(code) {
      if (!inBrowser()) return
      const found = find(code)
      if (found && found !== chosen) chosen = found
    },
  }
  setLocaleSource(locales)
  return locales
}
