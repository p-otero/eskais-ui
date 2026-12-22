import { isRecord } from "../core/guards.ts"

const answered = new WeakSet<object>()

/** `entry` is a record as the backend has it now, answered to a `request`: the cache takes it as it is. */
export function keepAnswered(entry: object): void {
  answered.add(entry)
}

function isAnswered<T>(value: unknown): value is T & object {
  return isRecord(value) && answered.has(value)
}

/** The records in an action's result that a `request` was answered with: the cache takes them as they are. */
export function answeredRecords<T>(result: unknown): T[] {
  if (isAnswered<T>(result)) return [result]
  const list: unknown = isRecord(result) ? result.succeeded : result
  return Array.isArray(list) ? list.filter(isAnswered<T>) : []
}
