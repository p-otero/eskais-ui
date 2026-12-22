import type { ActionFailed } from "../action/action-result.ts"
import { isBulkResult } from "../action/bulk.ts"
import type { ActionAnswer, FormErrorTexts, PartialAnswer } from "../forms/form-errors.ts"

/** A partial answer, worded. */
export type ActionFormPartial = { message: string; retryLabel: string | undefined }

/**
 * What a submit resolves with, never rejecting: `run`'s result with the form's words on top. A success has the
 * action's `message`; a failure its `fields` and `root` as the form shows them. `partial` keeps the form open.
 */
export type ActionFormResult<R, E extends string | number = never> =
  | {
      readonly ok: true
      readonly value: R
      readonly message: string | undefined
      readonly partial: ActionFormPartial | undefined
    }
  | (ActionFailed<E> & FormErrorTexts & { readonly partial: ActionFormPartial | undefined })

function bulkPartial<R>(
  answer: ActionAnswer<R>,
  worded: (done: number, failed: number) => string,
): PartialAnswer | undefined {
  const result = answer.result
  if (!isBulkResult(result) || result.failed.length === 0) return undefined
  return { message: worded(result.succeeded.length, result.failed.length) }
}

function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  if (a === b) return true
  const keysA = Object.keys(a)
  return keysA.length === Object.keys(b).length && keysA.every((key) => a[key] === b[key])
}

export { bulkPartial, sameRecord }
