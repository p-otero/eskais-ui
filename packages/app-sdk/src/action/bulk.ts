import type { ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import type { ErrorReason } from "../core/constants.ts"

export type BulkFailure<T> = { row: T; error: ServiceError & { reason: ErrorReason } }

/** Pass `idempotencyKey` back when retrying the failed rows, so each row keeps its key. */
export type BulkResult<T> = {
  succeeded: readonly T[]
  failed: readonly BulkFailure<T>[]
  idempotencyKey?: string | undefined
}

/**
 * What a bulk action's `batch` answers. Each row of `failed` failed alone: its `error` is classified like a thrown one,
 * and a string is the server's own sentence, a `conflict` with it as the `serverMessage`. `succeeded` is the other rows
 * unless given, as the records the server sent back.
 */
export type BulkBatchAnswer<T> = {
  succeeded?: readonly T[] | undefined
  failed?: readonly { row: T; error: unknown }[] | undefined
}

export function isBulkResult(value: unknown): value is BulkResult<unknown> {
  return isRecord(value) && Array.isArray(value.succeeded) && Array.isArray(value.failed)
}

/** Whether a bulk endpoint's answer says which rows it changed or didn't; any other answer means every row. */
export function isBulkBatchAnswer<T>(value: unknown): value is BulkBatchAnswer<T> {
  return (
    isRecord(value) &&
    (Array.isArray(value.succeeded) || Array.isArray(value.failed)) &&
    (value.succeeded === undefined || Array.isArray(value.succeeded)) &&
    (value.failed === undefined || Array.isArray(value.failed))
  )
}

export function failedRows<T>(result: BulkResult<T>): readonly T[] {
  return result.failed.map((entry) => entry.row)
}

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
