import { parseJson } from "./json.ts"

export interface PreferencesStore {
  get(key: string): Promise<unknown> | unknown
  set(key: string, value: unknown): Promise<void> | void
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
  return localPreferences(prefix, {
    getItem: (key) => globalThis.sessionStorage.getItem(key),
    setItem: (key, value) => globalThis.sessionStorage.setItem(key, value),
  })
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
  set(key: string, value: unknown): Promise<void>
}): PreferencesStore {
  return {
    get: (key) => service.get(key),
    set: (key, value) => service.set(key, value),
  }
}
