import { assumeType } from "../core/assume.ts"
import { DraftPersist, ValueType } from "../core/constants.ts"
import { isFunction, isNumber, isRecord } from "../core/guards.ts"
import { localPreferences, memoryPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { refuse, type Allowed } from "../core/refusal.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import { onSessionEnd } from "../session/session-end.ts"
import type { Session } from "../session/session.ts"

/** Where a draft's latest values are: not changed since the last save, changed, being saved, saved, or not saved. */
export const DraftStatus = { idle: "idle", dirty: "dirty", saving: "saving", saved: "saved", error: "error" } as const
export type DraftStatus = (typeof DraftStatus)[keyof typeof DraftStatus]

/**
 * When a draft saves its latest values at once. `sessionEnd` saves inside `endSession`, which waits for the save, and
 * when the session's user signs out without it.
 */
export const FlushOn = {
  back: "back",
  routeChange: "route-change",
  sessionEnd: "session-end",
  pagehide: "pagehide",
} as const
export type FlushOn = (typeof FlushOn)[keyof typeof FlushOn]

export type DraftOptions = {
  key: string | (() => string)
  /** `DraftPersist.memory` (default) keeps it for this page's life; `local` in this browser; or a store of yours. */
  persist?: DraftPersist | PreferencesStore
  /** How long a stored draft stays offered, in ms. Default a week. */
  ttl?: number
  /** Asks before losing changes; resolves to true to leave them. */
  ask?: () => Promise<boolean>
  /**
   * Asks before unsaved changes are lost: on closing the tab, and on in-app navigation through the `DataLayer`'s
   * router, with `useDialogs`' confirm in its words (`ask` replaces it). `false` asks nothing; left out, only the tab
   * asks, and the router too when there's an `ask`.
   */
  guard?: boolean
  /** Saves the latest values at once on each of these, instead of waiting for the form's next save. */
  flushOn?: readonly FlushOn[]
}

export type StoredDraft<V> = { values: V; savedAt: Date }

export type DraftSnapshot = {
  dirty: boolean
  stored: { savedAt: Date } | undefined
  status: DraftStatus
  /** Why the last save failed, while `status` is `DraftStatus.error`. */
  error: unknown
}

type EventSource = Pick<EventTarget, "addEventListener" | "removeEventListener">

/** What `flushOn` listens to. */
export type DraftSources = {
  router?: RouterAdapter | undefined
  session?: Session | undefined
  /** The window `back` and `pagehide` listen on: the page's by default. */
  target?: EventSource | undefined
}

export type Draft<V> = {
  key(): string
  getSnapshot(): DraftSnapshot
  subscribe(listener: () => void): () => void
  setDirty(dirty: boolean): void
  /** The latest values, saved on the next `flush` or `flushOn` event. */
  change(values: V): void
  /**
   * Saves `values`: one save at a time, and only the latest of those asked meanwhile runs after it. Values equal to
   * the stored ones aren't saved again. Resolves once the store holds them.
   */
  save(values: V): Promise<void>
  /** Saves the latest `change`, when it differs from what's stored. */
  flush(): Promise<void>
  load(): Promise<StoredDraft<V> | undefined>
  restore(): Allowed | StoredDraft<V>
  discard(): void
  guard(router: RouterAdapter | undefined, ask?: () => Promise<boolean>): () => void
  /** Listens for `flushOn`'s events; returns the function that stops, which flushes on a route change too. */
  watch(sources: DraftSources): () => void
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

function browserTarget(): EventSource | undefined {
  return typeof window === ValueType.undefined ? undefined : window
}

function listen(target: EventSource | undefined, type: string, listener: (event: Event) => void) {
  target?.addEventListener(type, listener)
  return () => target?.removeEventListener(type, listener)
}

const textOf = (values: unknown) => JSON.stringify(values) ?? ""

type Pending<V> = { values: V; text: string } | null

const initial: DraftSnapshot = { dirty: false, stored: undefined, status: DraftStatus.idle, error: undefined }

const same = (a: DraftSnapshot, b: DraftSnapshot) =>
  a.dirty === b.dirty && a.stored === b.stored && a.status === b.status && a.error === b.error

export function defineDraft<V>(options: DraftOptions): Draft<V> {
  const store = storeOf(options.persist)
  const ttl = options.ttl ?? 7 * 86_400_000
  const key = () => (isFunction(options.key) ? options.key() : options.key)
  const flushOn = new Set(options.flushOn ?? [])
  let snapshot = initial
  let stored: StoredDraft<V> | undefined
  let latest: { values: V; text: string } | undefined
  let held: string | undefined
  let pending: Pending<V> | undefined
  let draining = false
  let drained: Promise<void> = Promise.resolve()
  let signedIn: boolean | undefined
  const listeners = new Set<() => void>()
  const write = (next: Partial<DraftSnapshot>) => {
    const merged = { ...snapshot, ...next }
    if (same(merged, snapshot)) return
    snapshot = merged
    for (const listener of listeners) listener()
  }

  async function run(job: Exclude<Pending<V>, undefined>) {
    if (job === null) {
      held = undefined
      await store.set(key(), null)
      return
    }
    if (job.text === held) return
    write({ status: DraftStatus.saving, error: undefined })
    await store.set(key(), { values: job.values, savedAt: Date.now() })
    held = job.text
    if (pending === undefined) write({ status: latest && latest.text !== held ? DraftStatus.dirty : DraftStatus.saved })
  }

  async function drain() {
    for (let job = pending; job !== undefined; job = pending) {
      pending = undefined
      try {
        // oxlint-disable-next-line no-await-in-loop -- one save at a time, so the store ends with the latest values
        await run(job)
      } catch (error) {
        write({ status: DraftStatus.error, error })
      }
    }
    draining = false
  }

  function enqueue(job: Pending<V>): Promise<void> {
    pending = job
    if (!draining) {
      draining = true
      drained = drain()
    }
    return drained
  }

  const onBeforeUnload = (event: Event) => {
    if (snapshot.dirty) event.preventDefault()
  }

  async function settled(): Promise<void> {
    if (!draining) return
    await drained
    await settled()
  }

  const flush = () => (latest && latest.text !== held ? enqueue(latest) : drained)
  const flushNow = () => void flush()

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
    change(values) {
      latest = { values, text: textOf(values) }
      if (latest.text !== held) write({ status: DraftStatus.dirty })
    },
    save(values) {
      latest = { values, text: textOf(values) }
      return enqueue(latest)
    },
    flush,
    async load() {
      await settled()
      const raw = await store.get(key())
      if (!isRecord(raw) || !isNumber(raw.savedAt) || Date.now() - raw.savedAt > ttl) {
        stored = undefined
        write({ stored: undefined })
        return undefined
      }
      // Workaround: the draft was written by `save` with this form's values, under this form's key.
      stored = { values: assumeType<V>(raw.values), savedAt: new Date(raw.savedAt) }
      held = textOf(raw.values)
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
      latest = undefined
      void enqueue(null)
      write({ stored: undefined, dirty: false, status: DraftStatus.idle, error: undefined })
    },
    guard(router, ask = options.ask) {
      if (options.guard === false) return () => {}
      const unblock = router?.block && ask ? router.block(() => snapshot.dirty, ask) : undefined
      const stop = listen(browserTarget(), "beforeunload", onBeforeUnload)
      return () => {
        unblock?.()
        stop()
      }
    },
    watch({ router, session, target = browserTarget() }) {
      const stops: (() => void)[] = []
      if (flushOn.has(FlushOn.routeChange) && router) {
        let at = router.location()
        stops.push(
          router.subscribe(() => {
            const now = router.location()
            if (now === at) return
            at = now
            flushNow()
          }),
        )
      }
      if (flushOn.has(FlushOn.back)) stops.push(listen(target, "popstate", flushNow))
      if (flushOn.has(FlushOn.pagehide)) stops.push(listen(target, "pagehide", flushNow))
      if (flushOn.has(FlushOn.sessionEnd)) stops.push(onSessionEnd((ending) => ending.waitUntil(flush())))
      if (flushOn.has(FlushOn.sessionEnd) && session) {
        const check = () => {
          const now = session.user !== null
          if (signedIn === true && !now) flushNow()
          signedIn = now
        }
        check()
        stops.push(session.subscribe?.(check) ?? (() => {}))
      }
      return () => {
        for (const stop of stops) stop()
        if (flushOn.has(FlushOn.routeChange)) flushNow()
      }
    },
  }
}

export function isStoredDraft<V>(value: Allowed | StoredDraft<V>): value is StoredDraft<V> {
  return isRecord(value) && "values" in value && value.savedAt instanceof Date
}
