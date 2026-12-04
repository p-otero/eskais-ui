import { ErrorReason } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { appError } from "../errors/adapters.ts"
import { WorkErrorCode } from "./constants.ts"
import { abortedFailure, isPageHidden, sleep, whenVisible } from "./wait.ts"

export type PollOptions = {
  /** The first wait between two reads, in ms; 1 s by default. */
  interval?: number | undefined
  /** What each wait is multiplied by, up to `maxInterval`: 1 polls evenly; 1.5 by default. */
  backoff?: number | undefined
  /** The longest wait between two reads, in ms; 30 s by default. */
  maxInterval?: number | undefined
  /**
   * Gives up this many ms after the start with a `timeout` error (code `poll-timed-out`), after one last read. No
   * limit by default.
   */
  timeout?: number | undefined
  /** Stops polling: the promise rejects with an `aborted` error. */
  signal?: AbortSignal | undefined
  /** Reads while the tab is hidden too; by default polling waits for the tab to show. */
  whileHidden?: boolean | undefined
}

export type PollRead<T> = (context: { signal: AbortSignal; attempt: number }) => Promise<T>

/** What a poll reports as it goes, for a hook or a job to show. */
export type PollObserver<T> = {
  read?(data: T, attempts: number): void
  pause?(paused: boolean): void
}

const neverAborts = new AbortController().signal

export function pollTimedOut(): ServiceFailure {
  return new ServiceFailure(appError(ErrorReason.timeout, "Polling timed out.", { code: WorkErrorCode.pollTimedOut }))
}

/**
 * Reads until `isDone` says the result is final (a payment verified after a redirect, before its webhook lands) and
 * resolves with it. The waits grow by `backoff`; reading pauses while the tab is hidden. A read that throws rejects
 * with its error: give it a `defineErrors` policy's `run` to retry what's transient.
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
    const data = await read({ signal, attempt: attempts + 1 })
    if (signal.aborted) throw abortedFailure(signal)
    observer.read?.(data, attempts + 1)
    if (isDone(data)) return data
    const left = deadline - Date.now()
    if (left <= 0) throw pollTimedOut()
    await sleep(Math.min(wait, left), signal)
    return step(Math.min(wait * backoff, maxInterval), attempts + 1)
  }
  return step(options.interval ?? 1000, 0)
}
