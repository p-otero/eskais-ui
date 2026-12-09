import { assumeType } from "../core/assume.ts"
import { DraftPersist, ValueType } from "../core/constants.ts"
import { isFunction, isNumber, isRecord } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import { localPreferences, memoryPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { refuse, unavailableError, type Allowed } from "../core/refusal.ts"
import type { AttachContext, ListenerTarget } from "../core/contracts.ts"
import { classifyError, type AppError } from "../errors/define-errors.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import { onSessionEnd } from "../session/session-end.ts"
import type { Session } from "../session/session.ts"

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
  /** Default `DraftPersist.memory`, for this page's life. */
  persist?: DraftPersist | PreferencesStore
  /** In ms. Default a week. */
  ttl?: number
  /** Resolves to true to leave the changes. */
  ask?: () => Promise<boolean>
  /**
   * `true` asks on closing the tab and on navigation through the `DataLayer`'s router (`useDialogs`' confirm, or
   * `ask`). `false` asks nothing; left out, only the tab asks, and the router too when there's an `ask`.
   */
  guard?: boolean
  flushOn?: readonly FlushOn[]
}

export type StoredDraft<V> = { values: V; savedAt: Date }

export type DraftSnapshot = {
  dirty: boolean
  stored: { savedAt: Date } | undefined
  status: DraftStatus
  /** Why the last save failed. */
  error: AppError | undefined
}

/** @deprecated Use `AttachContext` with `attach`. */
export type DraftSources = {
  router?: RouterAdapter | undefined
  session?: Session | undefined
  /** Default the page's window. */
  target?: ListenerTarget | undefined
}

export type Draft<V> = {
  readonly options: DraftOptions
  key(): string
  getSnapshot(): DraftSnapshot
  subscribe(listener: () => void): () => void
  setDirty(dirty: boolean): void
  /** Saved on the next `flush` or `flushOn` event. */
  change(values: V): void
  /**
   * One save at a time; only the latest asked meanwhile runs after it. Values equal to the stored ones aren't saved
   * again. Resolves once the store holds them.
   */
  save(values: V): Promise<void>
  /** Saves the latest `change` when it differs from what's stored. */
  flush(): Promise<void>
  load(): Promise<StoredDraft<V> | undefined>
  /** Refuses when there's no draft loaded to restore. */
  checkRestore(): Allowed
  /** The loaded draft, which it forgets; throws the tagged refusal of `checkRestore` when there's none. */
  restore(): StoredDraft<V>
  discard(): void
  /**
   * Asks before leaving unsaved changes (the tab, and in-app navigation through `router` when there's an `ask` or the
   * options' one) and saves at once on each `flushOn` event. Returns the detach, which flushes too with
   * `FlushOn.routeChange`.
   */
  attach(context?: AttachContext): () => void
  /** @deprecated Use `attach({ router, ask })`. */
  guard(router: RouterAdapter | undefined, ask?: () => Promise<boolean>): () => void
  /** @deprecated Use `attach({ router, session, target })`. */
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

function browserTarget(): ListenerTarget | undefined {
  return typeof window === ValueType.undefined ? undefined : window
}

function listen(target: ListenerTarget | undefined, type: string, listener: (event: Event) => void) {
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
        write({ status: DraftStatus.error, error: classifyError(error, undefined) })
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

  function guard(router: RouterAdapter | undefined, ask = options.ask) {
    if (options.guard === false) return () => {}
    const unblock = router?.block && ask ? router.block(() => snapshot.dirty, ask) : undefined
    const stop = listen(browserTarget(), "beforeunload", onBeforeUnload)
    return () => {
      unblock?.()
      stop()
    }
  }

  function watch({ router, session, target = browserTarget() }: DraftSources) {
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
  }

  return {
    options,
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
    checkRestore: () => (stored ? true : refuse(packageText("noDraft"))),
    restore() {
      if (!stored) throw unavailableError("restore", packageText("noDraft"))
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
    attach(context = {}) {
      const unguard = guard(context.router, context.ask ?? options.ask)
      const unwatch = watch(context)
      return () => {
        unguard()
        unwatch()
      }
    },
    guard,
    watch,
  }
}

export function isStoredDraft<V>(value: Allowed | StoredDraft<V>): value is StoredDraft<V> {
  return isRecord(value) && "values" in value && value.savedAt instanceof Date
}
