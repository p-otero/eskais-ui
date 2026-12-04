import { ActionTargetKind } from "../core/constants.ts"
import type { ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import type { ErrorReason } from "../core/constants.ts"
import type { ActionTarget } from "./action.ts"

/** One row a bulk action couldn't change, and why. */
export type BulkFailure<T> = { row: T; error: ServiceError & { reason: ErrorReason } }

/**
 * What a bulk action did, row by row: the rows it changed and the ones it didn't with their reasons. Pass
 * `idempotencyKey` back when retrying the failed rows, so each row keeps its key.
 */
export type BulkResult<T> = {
  succeeded: readonly T[]
  failed: readonly BulkFailure<T>[]
  idempotencyKey?: string | undefined
}

export function isBulkResult(value: unknown): value is BulkResult<unknown> {
  return isRecord(value) && Array.isArray(value.succeeded) && Array.isArray(value.failed)
}

/** The failed rows as the target to run the action on again: `action.execute(failedTarget(result), input, …)`. */
export function failedTarget<T>(result: BulkResult<T>): ActionTarget<T> {
  return { kind: ActionTargetKind.rows, rows: result.failed.map((entry) => entry.row) }
}

/** Runs `work` over `items`, at most `limit` at once, keeping their order. */
export async function mapLimited<Item, Value>(
  items: readonly Item[],
  limit: number,
  work: (item: Item, index: number) => Promise<Value>,
): Promise<Value[]> {
  const results: Value[] = []
  let next = 0
  const worker = async (): Promise<void> => {
    if (next >= items.length) return
    const index = next
    next += 1
    results[index] = await work(items[index]!, index)
    return worker()
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker()))
  return results
}
