import { LiveStatus } from "../async/constants.ts"
import { backoffDelay, onWindow } from "../async/wait.ts"
import { ErrorReason, type LiveEventType } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { reasonOf, toServiceError } from "../core/errors.ts"
import { appError } from "../errors/adapters.ts"
import type { AppError, Errors } from "../errors/define-errors.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"

/**
 * One change a push source reports. A row (a Firestore document's data, an SSE message's JSON) is written into the
 * cache; an id alone refreshes what shows it; `invalidate` refreshes the resource.
 */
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

/** Where a subscription reports to. */
export type LiveSink<T, Id> = {
  /** One change, or a batch of them (a Firestore snapshot's `docChanges()`). */
  emit(events: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[]): void
  /** It's connected: a first snapshot came, an `EventSource` opened. An event counts as ready too. */
  ready(): void
  /** It failed: it's closed, and subscribed again after a backoff, or as soon as the browser is back online. */
  fail(error: unknown): void
}

export type LiveOptions<T, Id> = {
  /**
   * Opens the push source (Firestore `onSnapshot`, an `EventSource`, a WebSocket) and returns how to close it. It runs
   * in the browser only, once for every component that uses it.
   */
  subscribe(sink: LiveSink<T, Id>, context: CallContext): (() => void) | void
  /** The wait before subscribing again after failure `attempt` (0 first); exponential from 1 s to 30 s by default. */
  retry?: ((attempt: number) => number) | undefined
  /** How long it may connect before failing with `timeout`, in ms; 20 s by default. */
  timeout?: number | undefined
  /** How long changes gather before the lists they touch reload, in ms; 100 by default. */
  coalesce?: number | undefined
}

export type LiveSnapshot = {
  status: LiveStatus
  /** Why it isn't live, while it waits to subscribe again. */
  error: AppError | undefined
  /** When the last change arrived. */
  lastEventAt: number | undefined
}

export type LiveConnectOptions<T, Id> = {
  apply(events: readonly LiveEvent<T, Id>[]): void
  session?: Session | undefined
  errors?: Errors | undefined
}

export type LiveConnection = {
  getSnapshot(): LiveSnapshot
  subscribe(listener: () => void): () => void
  close(): void
}

export type Live<T, Id, F> = {
  readonly resource: Resource<T, Id, F>
  readonly options: LiveOptions<T, Id>
  /** Opens the source and keeps it open, subscribing again after a failure, until `close`. */
  connect(options: LiveConnectOptions<T, Id>): LiveConnection
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of live sources mixes row, id and filter types; each applies its own
export type AnyLive = Live<any, any, any>

function classify(raw: unknown, errors: Errors | undefined): AppError {
  if (errors) return errors.classify(raw)
  const error = toServiceError(raw)
  return { ...error, reason: reasonOf(error) }
}

/**
 * Pushes a resource's changes into its cache from a source the server drives, so lists and records follow it without
 * polling. Rows on screen update in place; a new row waits behind a held list's "N new rows" like any reload, and
 * counts refresh. `useLive(live)` keeps it open while a component shows; a failure is a status with its error, and
 * it subscribes again.
 */
export function defineLive<T, Id, F>(resource: Resource<T, Id, F>, options: LiveOptions<T, Id>): Live<T, Id, F> {
  const timeout = options.timeout ?? 20_000
  const retry = options.retry ?? ((attempt: number) => backoffDelay(attempt))

  function connect(given: LiveConnectOptions<T, Id>): LiveConnection {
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
      const open = current
      current = undefined
      open?.controller.abort()
      try {
        open?.close?.()
      } catch (error) {
        queueMicrotask(() => {
          throw error
        })
      }
    }

    function fail(raw: unknown, own: AbortController) {
      if (closed || current?.controller !== own) return
      teardown()
      write({ status: LiveStatus.error, error: classify(raw, given.errors) })
      clearTimeout(retryTimer)
      retryTimer = setTimeout(subscribeSource, retry(failures))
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

  return { resource, options, connect }
}
