import { ErrorReason, Operation } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { type AppError, type Errors, type RetryOptions } from "../errors/define-errors.ts"
import { classifyError } from "../errors/plain-error.ts"
import { onSessionEnd } from "../session/session-end.ts"
import type { Session } from "../session/session.ts"
import { epochOf } from "./clock.ts"
import { LeaseStatus } from "./constants.ts"
import { backoffDelay, isAbortFailure, onWindow } from "./wait.ts"

export type LeaseGrant = { expiresAt?: number | Date | string | undefined; token?: string | undefined } | void

/** `token` is the one the last grant gave. */
export type LeaseContext = CallContext & { token: string | undefined }

export type LeaseOptions = {
  /** Rejects when someone else holds it. */
  start(context: LeaseContext): Promise<LeaseGrant>
  /** A rejection that isn't transient (`conflict`, `forbidden`, `not-found`) loses it at once. */
  heartbeat(context: LeaseContext): Promise<LeaseGrant>
  /**
   * With `unloading` the page is going away and nothing waits for the promise: send it with
   * `fetch(…, { keepalive: true })` or `navigator.sendBeacon`.
   */
  end(context: LeaseContext & { unloading: boolean }): Promise<void> | void
  /** In ms. Half the time left on the grant, or 30 s, by default. */
  every?: number | undefined
  /**
   * A transient heartbeat failure retries until the grant expires, or `attempts` times (4 by default) without
   * `expiresAt`, waiting exponentially from 1 s with jitter by default.
   */
  retry?: RetryOptions | undefined
}

export type LeaseSnapshot = {
  status: LeaseStatus
  expiresAt: Date | undefined
  error: AppError | undefined
}

export type LeaseRunOptions = { session?: Session | undefined; errors?: Errors | undefined }

export type Lease = {
  getSnapshot(): LeaseSnapshot
  subscribe(listener: () => void): () => void
  /** While it's held or being taken, only replaces the calls; after it was released or lost, takes it again. */
  acquire(options: LeaseOptions, run?: LeaseRunOptions): void
  /** Does nothing to a lease that isn't held. `endSession` gives back every held lease too, and waits for `end`. */
  release(unloading?: boolean): void
}

const permanent = new Set<ErrorReason>([
  ErrorReason.conflict,
  ErrorReason.forbidden,
  ErrorReason.notFound,
  ErrorReason.validation,
  ErrorReason.unauthorized,
  ErrorReason.sessionExpired,
])

const idle: LeaseSnapshot = { status: LeaseStatus.idle, expiresAt: undefined, error: undefined }

/** Also given back on `pagehide`. Losing it is the status `lost`, with its error. */
export function createLease(): Lease {
  const listeners = new Set<() => void>()
  let snapshot = idle
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let token: string | undefined
  let run: LeaseRunOptions = {}
  let options: LeaseOptions | undefined
  let stopPageHide: (() => void) | undefined
  let stopSessionEnd: (() => void) | undefined

  const calls = (): LeaseOptions => {
    if (!options) throw new TypeError("The lease was never acquired.")
    return options
  }

  const write = (next: Partial<LeaseSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }

  const context = (signal: AbortSignal): LeaseContext => ({ signal, session: run.session, token })

  const call = (method: (context: LeaseContext) => Promise<LeaseGrant>, signal: AbortSignal) =>
    run.errors
      ? run.errors.run((base) => method({ ...base, token }), {
          operation: Operation.mutation,
          signal,
          session: run.session,
        })
      : method(context(signal))

  const granted = (grant: LeaseGrant) => {
    if (grant?.token !== undefined) token = grant.token
    const expiresAt = epochOf(grant?.expiresAt)
    write({
      status: LeaseStatus.held,
      error: undefined,
      expiresAt: expiresAt === undefined ? undefined : new Date(expiresAt),
    })
  }

  const nextBeat = () => {
    if (options?.every !== undefined) return options.every
    const expiresAt = snapshot.expiresAt?.getTime()
    return expiresAt === undefined ? 30_000 : Math.max(1000, (expiresAt - Date.now()) / 2)
  }

  const stop = () => {
    clearTimeout(timer)
    timer = undefined
    controller?.abort()
    controller = undefined
    stopPageHide?.()
    stopPageHide = undefined
    stopSessionEnd?.()
    stopSessionEnd = undefined
  }

  const lose = (error: AppError) => {
    stop()
    write({ status: LeaseStatus.lost, error })
  }

  function beat(signal: AbortSignal, failures: number, wait: number) {
    timer = setTimeout(() => {
      call((given) => calls().heartbeat(given), signal).then(
        (grant) => {
          if (signal.aborted) return
          granted(grant)
          beat(signal, 0, nextBeat())
        },
        (raw: unknown) => {
          if (signal.aborted || isAbortFailure(raw)) return
          const error = classifyError(raw, run.errors)
          const expiresAt = snapshot.expiresAt?.getTime()
          const expired =
            expiresAt === undefined ? failures >= (options?.retry?.attempts ?? 4) : Date.now() >= expiresAt
          if (permanent.has(error.reason) || expired) {
            lose(error)
            return
          }
          write({ status: LeaseStatus.renewing, error })
          beat(signal, failures + 1, options?.retry?.delay?.(failures, error) ?? backoffDelay(failures))
        },
      )
    }, wait)
  }

  function giveBack(unloading: boolean): Promise<void> {
    const held = snapshot.status === LeaseStatus.held || snapshot.status === LeaseStatus.renewing
    const acquiring = snapshot.status === LeaseStatus.acquiring
    if (!held && !acquiring) return Promise.resolve()
    stop()
    write({ status: LeaseStatus.released })
    if (!held) return Promise.resolve()
    const ending = new AbortController()
    return Promise.resolve()
      .then(() => calls().end({ ...context(ending.signal), unloading }))
      .catch(() => undefined)
  }

  const release = (unloading = false) => void giveBack(unloading)

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    acquire(given, using = {}) {
      options = given
      const busy = [LeaseStatus.held, LeaseStatus.acquiring, LeaseStatus.renewing]
      if (busy.some((status) => status === snapshot.status)) return
      run = using
      token = undefined
      const own = new AbortController()
      controller = own
      write({ status: LeaseStatus.acquiring, error: undefined, expiresAt: undefined })
      stopPageHide = onWindow("pagehide", () => release(true))
      stopSessionEnd = onSessionEnd((ending) => ending.waitUntil(giveBack(false)))
      call((asked) => given.start(asked), own.signal).then(
        (grant) => {
          if (own.signal.aborted) {
            void Promise.resolve(given.end({ ...context(new AbortController().signal), unloading: false })).catch(
              () => undefined,
            )
            return
          }
          granted(grant)
          beat(own.signal, 0, nextBeat())
        },
        (raw: unknown) => {
          if (own.signal.aborted || isAbortFailure(raw)) return
          stop()
          write({ status: LeaseStatus.failed, error: classifyError(raw, run.errors) })
        },
      )
    },
    release,
  }
}
