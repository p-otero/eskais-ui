import { ServiceErrorKind, ValueType } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { toServiceError } from "../core/errors.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { PreferencesStore } from "../view/preferences.ts"

/** Next.js's `await cookies()`, or anything that reads a cookie by name. */
export type CookieReader = { get(name: string): { value: string } | undefined }

/** Preferences in cookies, which the server reads too: a server component renders the chosen value. */
export type CookiePreferences = PreferencesStore & {
  /** The cookie that holds `key`. */
  cookieName(key: string): string
  /** The value under `key` in `cookies`: Next.js's `await cookies()` on the server. */
  read(cookies: CookieReader, key: string): unknown
}

export type CookiePreferencesOptions = {
  /** Each cookie's name starts with it. Default `app-sdk`. */
  prefix?: string
  /** How long a cookie lasts, in seconds. Default a year. */
  maxAge?: number
  path?: string
  /** For tests, or a document of your own: reads and writes `document.cookie`. */
  document?: { cookie: string }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function decode(raw: string | undefined): unknown {
  if (raw === undefined) return undefined
  // Spec: a server framework may hand the value already URI-decoded (Next.js's `cookies()` does), the browser never.
  const plain = parseJson(raw)
  if (plain !== undefined) return plain
  try {
    return parseJson(decodeURIComponent(raw))
  } catch {
    return undefined
  }
}

function cookieValue(header: string, name: string): string | undefined {
  for (const part of header.split(";")) {
    const at = part.indexOf("=")
    if (at !== -1 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim()
  }
  return undefined
}

/**
 * Preferences in this site's cookies, one per key, as JSON: the browser writes `document.cookie` and a server
 * component reads the same value with `read(await cookies(), key)`, so the first render is already right. Keep
 * values small: a cookie travels with every request.
 */
export function cookiePreferences(options: CookiePreferencesOptions = {}): CookiePreferences {
  const prefix = options.prefix ?? "app-sdk"
  const maxAge = options.maxAge ?? 31_536_000
  const path = options.path ?? "/"
  const page = () => options.document ?? (typeof document === ValueType.undefined ? undefined : document)
  const cookieName = (key: string) => encodeURIComponent(`${prefix}.${key}`)
  return {
    cookieName,
    read: (cookies, key) => decode(cookies.get(cookieName(key))?.value),
    get(key) {
      const target = page()
      return target ? decode(cookieValue(target.cookie, cookieName(key))) : undefined
    },
    set(key, value) {
      const target = page()
      if (!target) return
      const remove = value === null || value === undefined
      const encoded = remove ? "" : encodeURIComponent(JSON.stringify(value))
      target.cookie = `${cookieName(key)}=${encoded}; Max-Age=${String(remove ? 0 : maxAge)}; Path=${path}; SameSite=Lax`
    },
  }
}

export function isCookiePreferences(store: PreferencesStore): store is CookiePreferences {
  return isFunction(Reflect.get(store, "cookieName")) && isFunction(Reflect.get(store, "read"))
}

/** The part of a `ResourceService` a settings store calls: a record per key. */
export type PreferencesService = {
  get(id: string, context: CallContext): Promise<unknown>
  update(id: string, patch: Record<string, unknown>, context: CallContext): Promise<unknown>
}

/**
 * Preferences on your server, through a service shaped like a resource's (`restService`, `springService`, your own):
 * `get(key)` reads a record by key and `update(key, values)` writes it. A key the server doesn't have yet reads as
 * nothing, so the defaults show.
 */
export function servicePreferences(
  service: PreferencesService,
  options: { context?: () => Partial<CallContext> } = {},
): PreferencesStore {
  const context = (): CallContext => ({ signal: new AbortController().signal, ...options.context?.() })
  return {
    async get(key) {
      try {
        return await service.get(key, context())
      } catch (error) {
        if (toServiceError(error).kind === ServiceErrorKind.notFound) return undefined
        throw error
      }
    },
    async set(key, value) {
      await service.update(key, isRecord(value) ? value : { value }, context())
    },
  }
}
