import type { CallContext } from "./contracts.ts"
import { isRecord, isString } from "./guards.ts"
import type { ViewState } from "./view.ts"

/** Where favourites, recents, columns and folded groups persist. A store may answer synchronously or not. */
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

function parse(raw: string | null): unknown {
  if (raw === null) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/**
 * Preferences in this browser's `localStorage`, under `prefix:key`. Reads and writes never throw: a private window
 * or blocked storage reads nothing and forgets the write.
 */
export function localPreferences(
  prefix = "app-sdk",
  storage: StorageLike | undefined = defaultStorage(),
): PreferencesStore {
  return {
    get(key) {
      try {
        return parse(storage?.getItem(`${prefix}:${key}`) ?? null)
      } catch {
        return undefined
      }
    },
    set(key, value) {
      try {
        storage?.setItem(`${prefix}:${key}`, JSON.stringify(value))
      } catch {
        // Security: storage that refuses a write (quota, a private window) loses a preference, never the screen.
      }
    },
  }
}

/** Preferences in memory: tests, server rendering, or a session that shouldn't persist. */
export function memoryPreferences(initial: Record<string, unknown> = {}): PreferencesStore {
  const values = new Map(Object.entries(initial))
  return {
    get: (key) => values.get(key),
    set(key, value) {
      values.set(key, value)
    },
  }
}

/** Preferences on your server: `get(key)` and `set(key, value)` call it. */
export function remotePreferences(service: {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}): PreferencesStore {
  return { get: (key) => service.get(key), set: (key, value) => service.set(key, value) }
}

/** A view someone saved: filter, sort and columns under a name. */
export type SavedView<F> = {
  id: string
  label: string
  resource: string
  state: Partial<ViewState<F>>
  shared?: boolean
  isDefault?: boolean
  /** Kept in this browser only: no other device or colleague sees it. */
  local?: boolean
}

/** Where saved views live. Without one, `defineView` keeps them in this browser (`localViews`). */
export interface ViewStore<F> {
  list(resource: string, context: CallContext): Promise<SavedView<F>[]>
  save(view: SavedView<F>, context: CallContext): Promise<SavedView<F>>
  remove(id: string, context: CallContext): Promise<void>
}

function isSavedView(value: unknown): value is SavedView<never> {
  return isRecord(value) && isString(value.id) && isString(value.label) && isString(value.resource)
}

const viewsKey = (resource: string) => `views:${resource}`

/** Saved views in a `PreferencesStore` (this browser's by default), each marked `local`. */
export function localViews<F>(store: PreferencesStore = localPreferences()): ViewStore<F> {
  const read = async (resource: string): Promise<SavedView<F>[]> => {
    const stored = await store.get(viewsKey(resource))
    return Array.isArray(stored) ? stored.filter(isSavedView).map((view) => ({ ...view, local: true })) : []
  }
  const owners = new Map<string, string>()
  return {
    async list(resource) {
      const views = await read(resource)
      for (const view of views) owners.set(view.id, resource)
      return views
    },
    async save(view) {
      const views = await read(view.resource)
      const saved: SavedView<F> = { ...view, local: true }
      const next = views.some((entry) => entry.id === view.id)
        ? views.map((entry) => (entry.id === view.id ? saved : entry))
        : [...views, saved]
      owners.set(view.id, view.resource)
      await store.set(viewsKey(view.resource), next)
      return saved
    },
    async remove(id) {
      const resource = owners.get(id)
      if (resource === undefined) return
      const views = await read(resource)
      await store.set(
        viewsKey(resource),
        views.filter((view) => view.id !== id),
      )
    },
  }
}
