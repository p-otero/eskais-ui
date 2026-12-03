import { assumeType } from "./assume.ts"
import { DraftPersist, ValueType } from "./constants.ts"
import { isFunction, isNumber, isRecord } from "./guards.ts"
import { localPreferences, memoryPreferences, type PreferencesStore } from "./preferences.ts"
import { refuse, type Allowed } from "./refusal.ts"
import type { RouterAdapter } from "./router.ts"

export type DraftOptions = {
  key: string | (() => string)
  /** `DraftPersist.memory` (default) keeps it for this page's life; `local` in this browser; or a store of yours. */
  persist?: DraftPersist | PreferencesStore
  /** How long a stored draft stays offered, in ms. Default a week. */
  ttl?: number
  /** Asks before losing changes; resolves to true to leave them. */
  ask?: () => Promise<boolean>
}

export type StoredDraft<V> = { values: V; savedAt: Date }

export type DraftSnapshot = {
  /** Unsaved changes in the form now. */
  dirty: boolean
  /** A stored draft from before, offered to restore. */
  stored: { savedAt: Date } | undefined
}

export type Draft<V> = {
  key(): string
  getSnapshot(): DraftSnapshot
  subscribe(listener: () => void): () => void
  setDirty(dirty: boolean): void
  /** Keeps the values as the draft (with `DraftPersist.memory`, until the page closes). */
  save(values: V): void
  /** Looks for a stored draft and offers it. */
  load(): Promise<StoredDraft<V> | undefined>
  /** The stored draft's values, for `restore`; refuses with why when there is none. */
  restore(): Allowed | StoredDraft<V>
  /** Forgets the stored draft and the dirty flag. */
  discard(): void
  /** Asks before the router leaves or the tab closes while dirty. Returns the cleanup. */
  guard(router: RouterAdapter | undefined, ask?: () => Promise<boolean>): () => void
}

const sessionDrafts = memoryPreferences()
let localDrafts: PreferencesStore | undefined

function storeOf(persist: DraftOptions["persist"]): PreferencesStore {
  if (persist === undefined || persist === DraftPersist.memory) return sessionDrafts
  if (persist === DraftPersist.local) {
    localDrafts ??= localPreferences("app-sdk-draft")
    return localDrafts
  }
  return persist
}

/** Unsaved changes for any form: a warning before they're lost, and with `DraftPersist.local`, a draft to restore. */
export function defineDraft<V>(options: DraftOptions): Draft<V> {
  const store = storeOf(options.persist)
  const ttl = options.ttl ?? 7 * 86_400_000
  const key = () => (isFunction(options.key) ? options.key() : options.key)
  let snapshot: DraftSnapshot = { dirty: false, stored: undefined }
  let stored: StoredDraft<V> | undefined
  const listeners = new Set<() => void>()
  const write = (next: Partial<DraftSnapshot>) => {
    const merged = { ...snapshot, ...next }
    if (merged.dirty === snapshot.dirty && merged.stored === snapshot.stored) return
    snapshot = merged
    for (const listener of listeners) listener()
  }

  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (snapshot.dirty) event.preventDefault()
  }

  return {
    key,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setDirty: (dirty) => write({ dirty }),
    save(values) {
      void store.set(key(), { values, savedAt: Date.now() })
    },
    async load() {
      const raw = await store.get(key())
      if (!isRecord(raw) || !isNumber(raw.savedAt) || Date.now() - raw.savedAt > ttl) {
        stored = undefined
        write({ stored: undefined })
        return undefined
      }
      // Workaround: the draft was written by `save` with this form's values, under this form's key.
      stored = { values: assumeType<V>(raw.values), savedAt: new Date(raw.savedAt) }
      write({ stored: { savedAt: stored.savedAt } })
      return stored
    },
    restore() {
      if (!stored) return refuse("there is no draft")
      const found = stored
      stored = undefined
      write({ stored: undefined })
      return found
    },
    discard() {
      stored = undefined
      void store.set(key(), null)
      write({ stored: undefined, dirty: false })
    },
    guard(router, ask = options.ask) {
      const unblock = router?.block && ask ? router.block(() => snapshot.dirty, ask) : undefined
      const target = typeof window === ValueType.undefined ? undefined : window
      target?.addEventListener("beforeunload", onBeforeUnload)
      return () => {
        unblock?.()
        target?.removeEventListener("beforeunload", onBeforeUnload)
      }
    },
  }
}

export function isStoredDraft<V>(value: Allowed | StoredDraft<V>): value is StoredDraft<V> {
  return isRecord(value) && "values" in value && value.savedAt instanceof Date
}
