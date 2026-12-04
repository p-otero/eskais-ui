import { ServiceErrorKind, ValueType } from "../core/constants.ts"
import { ServiceFailure, toServiceError } from "../core/errors.ts"

export function abortedFailure(signal: AbortSignal): ServiceFailure {
  return new ServiceFailure(toServiceError(signal.reason ?? new DOMException("Aborted", "AbortError")))
}

export function isAbortFailure(error: unknown): boolean {
  return toServiceError(error).kind === ServiceErrorKind.aborted
}

/** Waits `ms`, or rejects with an `aborted` `ServiceFailure` as soon as `signal` aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortedFailure(signal))
      return
    }
    const stop = () => {
      clearTimeout(timer)
      if (signal) reject(abortedFailure(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop)
      resolve()
    }, ms)
    signal?.addEventListener("abort", stop, { once: true })
  })
}

const pageDocument = () => (typeof document === ValueType.undefined ? undefined : document)

export function isPageHidden(): boolean {
  return pageDocument()?.visibilityState === "hidden"
}

/** Resolves once the tab shows (at once when it already does, or there's no document), or rejects when aborted. */
export function whenVisible(signal?: AbortSignal): Promise<void> {
  const page = pageDocument()
  if (!page || !isPageHidden()) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      page.removeEventListener("visibilitychange", check)
      signal?.removeEventListener("abort", stop)
    }
    const check = () => {
      if (isPageHidden()) return
      done()
      resolve()
    }
    const stop = () => {
      done()
      if (signal) reject(abortedFailure(signal))
    }
    if (signal?.aborted === true) {
      reject(abortedFailure(signal))
      return
    }
    page.addEventListener("visibilitychange", check)
    signal?.addEventListener("abort", stop, { once: true })
  })
}

/** Exponential from `base` with jitter, at most `max`: the wait before retry `attempt` (0 first). */
export function backoffDelay(attempt: number, base = 1000, max = 30_000): number {
  const ceiling = Math.min(base * 2 ** attempt, max)
  return ceiling / 2 + Math.random() * (ceiling / 2)
}

/** Listens on `window` when there is one; returns the removal. */
export function onWindow<Name extends keyof WindowEventMap>(
  name: Name,
  listener: (event: WindowEventMap[Name]) => void,
): () => void {
  if (typeof window === ValueType.undefined) return () => {}
  window.addEventListener(name, listener)
  return () => window.removeEventListener(name, listener)
}

/** Settles as `promise` does, or rejects with an `aborted` `ServiceFailure` as soon as `signal` aborts. */
export function untilAborted<Value>(promise: Promise<Value>, signal: AbortSignal): Promise<Value> {
  return new Promise<Value>((resolve, reject) => {
    if (signal.aborted) {
      reject(abortedFailure(signal))
      return
    }
    const stop = () => reject(abortedFailure(signal))
    signal.addEventListener("abort", stop, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop))
  })
}
