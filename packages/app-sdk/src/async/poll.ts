import { ErrorReason } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { appError } from "../errors/adapters.ts"
import { pollDelay, rateLimitedUntil } from "../refresh/rate-limit.ts"
import { WorkErrorCode } from "./constants.ts"
import { abortedFailure, isPageHidden, sleep, whenVisible } from "./wait.ts"

export type PollOptions = {
  /** The first wait between reads, in ms. Default 1 s. */
  interval?: number | undefined
  /** Each wait is multiplied by it, up to `maxInterval`. Default 1.5. */
  backoff?: number | undefined
  /** In ms. Default 30 s. */
  maxInterval?: number | undefined
  /**
   * In ms from the start: then it rejects with a `timeout` error (`WorkErrorCode.pollTimedOut`) after one last read. No
   * limit by default.
   */
  timeout?: number | undefined
  /** Rejects with an `aborted` error. */
  signal?: AbortSignal | undefined
  /** By default reading waits while the tab is hidden. */
  whileHidden?: boolean | undefined
}

export type PollRead<T> = (context: { signal: AbortSignal; attempt: number }) => Promise<T>

export type PollObserver<T> = {
  read?(data: T, attempts: number): void
  pause?(paused: boolean): void
}

const neverAborts = new AbortController().signal

export function pollTimedOut(): ServiceFailure {
  return new ServiceFailure(appError(ErrorReason.timeout, "Polling timed out.", { code: WorkErrorCode.pollTimedOut }))
}

/**
 * Resolves with the first read `isDone` accepts. A rate-limited read (429) waits for its `Retry-After`, at least the
 * current interval, and reads again; any other read that throws rejects with its error: wrap `read` in a
 * `defineErrors` policy's `run` to retry what's transient.
 */
export function pollUntil<T>(
  read: PollRead<T>,
  isDone: (data: T) => boolean,
  options: PollOptions = {},
  observer: PollObserver<T> = {},
): Promise<T> {
  const signal = options.signal ?? neverAborts
  const backoff = options.backoff ?? 1.5
  const maxInterval = options.maxInterval ?? 30_000
  const deadline = options.timeout === undefined ? Number.POSITIVE_INFINITY : Date.now() + options.timeout
  const step = async (wait: number, attempts: number): Promise<T> => {
    if (options.whileHidden !== true && isPageHidden()) {
      observer.pause?.(true)
      await whenVisible(signal)
      observer.pause?.(false)
    }
    if (signal.aborted) throw abortedFailure(signal)
    const outcome = await read({ signal, attempt: attempts + 1 }).then(
      (value) => ({ value }),
      (error: unknown) => {
        const until = rateLimitedUntil(error)
        if (until === undefined) throw error
        return { until }
      },
    )
    if (signal.aborted) throw abortedFailure(signal)
    if ("until" in outcome) {
      const left = deadline - Date.now()
      if (left <= 0) throw pollTimedOut()
      await sleep(Math.min(pollDelay(wait, outcome.until), left), signal)
      return step(wait, attempts + 1)
    }
    const data = outcome.value
    observer.read?.(data, attempts + 1)
    if (isDone(data)) return data
    const left = deadline - Date.now()
    if (left <= 0) throw pollTimedOut()
    await sleep(Math.min(wait, left), signal)
    return step(Math.min(wait * backoff, maxInterval), attempts + 1)
  }
  return step(options.interval ?? 1000, 0)
}
