import { parseJson } from "./json.ts"

/** Where a browser store keeps its values: `localStorage`, `sessionStorage` or a cookie, as JSON. */
export const PreferencesPlace = { local: "localStorage", session: "sessionStorage", cookie: "cookie" } as const
export type PreferencesPlace = (typeof PreferencesPlace)[keyof typeof PreferencesPlace]

/** Where a key lives, for a script in `<head>` that reads it before the page's own code runs. */
export type PreferencesLocation = {
  readonly place: PreferencesPlace
  /** The storage item's or cookie's name for `key`. */
  name(key: string): string
}

export interface PreferencesStore {
  get(key: string): Promise<unknown> | unknown
  /** May resolve with what the store kept: a versioned setting takes its new version from it. */
  set(key: string, value: unknown): Promise<unknown> | unknown
  /** Set by `localPreferences`, `sessionPreferences` and `cookiePreferences`; a store elsewhere has none. */
  readonly location?: PreferencesLocation | undefined
}

type StorageLike = Pick<Storage, "getItem" | "setItem">

function defaultStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/**
 * Under `prefix:key`. Reads and writes never throw: blocked storage reads nothing and forgets the write. Storage is
 * touched only on a read or write, so a module or a server render can create one.
 */
export function localPreferences(prefix = "app-sdk", storage?: StorageLike): PreferencesStore {
  const store = () => storage ?? defaultStorage()
  return {
    ...(storage === undefined
      ? { location: { place: PreferencesPlace.local, name: (key) => `${prefix}:${key}` } }
      : {}),
    get(key) {
      try {
        const raw = store()?.getItem(`${prefix}:${key}`) ?? null
        return raw === null ? undefined : parseJson(raw)
      } catch {
        return undefined
      }
    },
    set(key, value) {
      try {
        store()?.setItem(`${prefix}:${key}`, JSON.stringify(value))
      } catch {
        // Security: storage that refuses a write (quota, a private window) loses a preference, never the screen.
      }
    },
  }
}

/** Under `prefix:key`. Like `localPreferences`, never throws and touches storage only on a read or write. */
export function sessionPreferences(prefix = "app-sdk"): PreferencesStore {
  const store = localPreferences(prefix, {
    getItem: (key) => globalThis.sessionStorage.getItem(key),
    setItem: (key, value) => globalThis.sessionStorage.setItem(key, value),
  })
  return { ...store, location: { place: PreferencesPlace.session, name: (key) => `${prefix}:${key}` } }
}

export function memoryPreferences(initial: Record<string, unknown> = {}): PreferencesStore {
  const values = new Map(Object.entries(initial))
  return {
    get: (key) => values.get(key),
    set(key, value) {
      values.set(key, value)
    },
  }
}

export function remotePreferences(service: {
  get(key: string): Promise<unknown>
  /** May resolve with what the server kept, for a versioned setting. */
  set(key: string, value: unknown): Promise<unknown>
}): PreferencesStore {
  return {
    get: (key) => service.get(key),
    set: (key, value) => service.set(key, value),
  }
}
