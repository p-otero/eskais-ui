import { ErrorReason } from "../core/constants.ts"
import { reasonOf, toServiceError } from "../core/errors.ts"

/**
 * When a rate-limited call may run again: its `retryAt` (from `Retry-After`), else `now` when the server didn't say.
 * `undefined` for any other error.
 */
export function rateLimitedUntil(error: unknown, now: number = Date.now()): number | undefined {
  const known = toServiceError(error)
  if (reasonOf(known) !== ErrorReason.rateLimited) return undefined
  return Math.max(now, known.retryAt ?? now)
}

/** The wait before a poll's next read: the interval, or longer while the server asked to wait until `until`. */
export function pollDelay(interval: number, until: number | undefined, now: number = Date.now()): number {
  return Math.max(interval, until === undefined ? 0 : until - now)
}
