import { LiveStatus } from "../async/constants.ts"
import { backoffDelay, onWindow } from "../async/wait.ts"
import { ErrorReason, type LiveEventType } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { appError } from "../errors/adapters.ts"
import { classifyError, type AppError, type Errors, type RetryOptions } from "../errors/define-errors.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"

/** A row is written into the cache; an id alone refreshes what shows it; `invalidate` refreshes the resource. */
export type LiveEvent<T, Id> =
  | { type: typeof LiveEventType.created | typeof LiveEventType.updated; row: T }
  | {
      type:
        | typeof LiveEventType.created
        | typeof LiveEventType.updated
        | typeof LiveEventType.removed
        | typeof LiveEventType.restored
      id: Id
    }
  | { type: typeof LiveEventType.invalidate }

export type LiveSink<T, Id> = {
  emit(events: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[]): void
  /** An event counts as ready too. */
  ready(): void
  /** Closes it, and subscribes again after the retry delay or as soon as the browser is back online. */
  fail(error: unknown): void
}

export type LiveOptions<T, Id> = {
  /** Returns how to close the source. Runs in the browser only, once for every component that uses it. */
  subscribe(sink: LiveSink<T, Id>, context: CallContext): (() => void) | void
  /**
   * How it subscribes again after a failure: without end by default (`attempts` stops it in `LiveStatus.error` until
   * the browser is back online), waiting exponentially from 1 s to 30 s with jitter.
   */
  retry?: RetryOptions | undefined
  /** How long it may connect before failing with `timeout`, in ms. Default 20 000. */
  timeout?: number | undefined
  /** How long changes gather before the lists they touch reload, in ms. Default 100. */
  coalesce?: number | undefined
}

export type LiveSnapshot = {
  status: LiveStatus
  error: AppError | undefined
  lastEventAt: number | undefined
}

export type LiveOpenOptions<T, Id> = {
  apply(events: readonly LiveEvent<T, Id>[]): void
  session?: Session | undefined
  errors?: Errors | undefined
}

/** @deprecated Use `LiveOpenOptions`. */
export type LiveConnectOptions<T, Id> = LiveOpenOptions<T, Id>

export type LiveRun = {
  getSnapshot(): LiveSnapshot
  subscribe(listener: () => void): () => void
  close(): void
}

/** @deprecated Use `LiveRun`. */
export type LiveConnection = LiveRun

export type Live<T, Id, F> = {
  readonly resource: Resource<T, Id, F>
  readonly options: LiveOptions<T, Id>
  /** Keeps the source open, subscribing again after a failure, until `close`. */
  open(options: LiveOpenOptions<T, Id>): LiveRun
  /** @deprecated Use `open`. */
  connect(options: LiveOpenOptions<T, Id>): LiveRun
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of live sources mixes row, id and filter types; each applies its own
export type AnyLive = Live<any, any, any>

/** Rows on screen update in place; a new row waits behind a held list's "N new rows" like any reload, and counts refresh. */
export function defineLive<T, Id, F>(resource: Resource<T, Id, F>, options: LiveOptions<T, Id>): Live<T, Id, F> {
  const timeout = options.timeout ?? 20_000
  const attempts = options.retry?.attempts ?? Number.POSITIVE_INFINITY

  function open(given: LiveOpenOptions<T, Id>): LiveRun {
    const listeners = new Set<() => void>()
    let snapshot: LiveSnapshot = { status: LiveStatus.connecting, error: undefined, lastEventAt: undefined }
    let closed = false
    let failures = 0
    let current: { controller: AbortController; close: (() => void) | void } | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let readyTimer: ReturnType<typeof setTimeout> | undefined

    const write = (next: Partial<LiveSnapshot>) => {
      snapshot = { ...snapshot, ...next }
      for (const listener of listeners) listener()
    }

    const teardown = () => {
      clearTimeout(readyTimer)
      const running = current
      current = undefined
      running?.controller.abort()
      try {
        running?.close?.()
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }

    function fail(raw: unknown, own: AbortController) {
      if (closed || current?.controller !== own) return
      teardown()
      const error = classifyError(raw, given.errors)
      write({ status: LiveStatus.error, error })
      clearTimeout(retryTimer)
      if (failures >= attempts) return
      retryTimer = setTimeout(subscribeSource, options.retry?.delay?.(failures, error) ?? backoffDelay(failures))
      failures += 1
    }

    function subscribeSource() {
      if (closed) return
      clearTimeout(retryTimer)
      teardown()
      const controller = new AbortController()
      const entry: { controller: AbortController; close: (() => void) | void } = { controller, close: undefined }
      current = entry
      if (snapshot.status !== LiveStatus.error) write({ status: LiveStatus.connecting })
      const ready = () => {
        if (current !== entry || snapshot.status === LiveStatus.live) return
        clearTimeout(readyTimer)
        failures = 0
        write({ status: LiveStatus.live, error: undefined })
      }
      const sink: LiveSink<T, Id> = {
        emit(events) {
          if (current !== entry) return
          ready()
          const list: readonly LiveEvent<T, Id>[] = Array.isArray(events) ? events : [events]
          if (list.length === 0) return
          write({ lastEventAt: Date.now() })
          given.apply(list)
        },
        ready,
        fail: (raw) => fail(raw, controller),
      }
      readyTimer = setTimeout(
        () => fail(appError(ErrorReason.timeout, "The live source didn't connect."), controller),
        timeout,
      )
      try {
        entry.close = options.subscribe(sink, { signal: controller.signal, session: given.session })
        if (current !== entry) entry.close?.()
      } catch (raw) {
        fail(raw, controller)
      }
    }

    const stopOnline = onWindow("online", () => {
      if (snapshot.status === LiveStatus.error) subscribeSource()
    })
    subscribeSource()

    return {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      close() {
        if (closed) return
        closed = true
        clearTimeout(retryTimer)
        stopOnline()
        teardown()
        write({ status: LiveStatus.closed })
      },
    }
  }

  return { resource, options, open, connect: open }
}
