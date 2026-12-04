import { isNumber, isRecord, isString } from "../core/guards.ts"

const seconds = /^\s*\d+(?:\.\d+)?\s*$/u

/** An epoch in ms from `Retry-After`'s seconds (`"120"`, `120`) or HTTP date; `undefined` for anything else. */
export function retryAtOf(value: unknown, now: number = Date.now()): number | undefined {
  if (isNumber(value)) return Number.isFinite(value) && value >= 0 ? now + value * 1000 : undefined
  if (!isString(value)) return undefined
  if (seconds.test(value)) return now + Number(value) * 1000
  const date = Date.parse(value)
  return Number.isNaN(date) ? undefined : date
}

/** From the `Retry-After` header, else a body's `retryAfter` (seconds) or `retryAt` (a date). */
export function retryAtOfResponse(headers: Headers | undefined, body: unknown, now: number = Date.now()) {
  const header = headers?.get("retry-after") ?? undefined
  const fromHeader = retryAtOf(header, now)
  if (fromHeader !== undefined) return fromHeader
  if (!isRecord(body)) return undefined
  if (isString(body.retryAt)) {
    const date = Date.parse(body.retryAt)
    if (!Number.isNaN(date)) return date
  }
  return retryAtOf(body.retryAfter, now)
}
