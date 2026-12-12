import { isNumber, isString } from "./guards.ts"

/** A `Date`, an ISO text or an epoch as milliseconds; `undefined` for anything that isn't an instant. */
export function timeOf(value: unknown): number | undefined {
  if (value instanceof Date) return value.getTime()
  if (!isString(value) && !isNumber(value)) return undefined
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? undefined : time
}
