import { ServiceErrorKind, ValueType } from "../core/constants.ts"
import { ServiceFailure, serviceError, toServiceError } from "../core/errors.ts"

/** A timeout signal (`AbortSignal.timeout`) is a `network` timeout; any other reason, the caller's own too, an abort. */
export function abortedFailure(signal: AbortSignal): ServiceFailure {
  const reason: unknown = signal.reason ?? new DOMException("Aborted", "AbortError")
  const error = toServiceError(reason)
  if (error.kind === ServiceErrorKind.network || error.kind === ServiceErrorKind.aborted)
    return new ServiceFailure(error)
  return new ServiceFailure(serviceError(ServiceErrorKind.aborted, "The request was cancelled.", { cause: reason }))
}

export function isAbortFailure(error: unknown): boolean {
  return toServiceError(error).kind === ServiceErrorKind.aborted
}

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

export function backoffDelay(attempt: number, base = 1000, max = 30_000): number {
  const ceiling = Math.min(base * 2 ** attempt, max)
  return ceiling / 2 + Math.random() * (ceiling / 2)
}

export function onWindow<Name extends keyof WindowEventMap>(
  name: Name,
  listener: (event: WindowEventMap[Name]) => void,
): () => void {
  if (typeof window === ValueType.undefined) return () => {}
  window.addEventListener(name, listener)
  return () => window.removeEventListener(name, listener)
}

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
