import { assumeType } from "../core/assume.ts"
import { ErrorReason } from "../core/constants.ts"
import { ActionRefusedError } from "../core/decision.ts"
import type { AppError } from "../errors/define-errors.ts"
import { formPath } from "../errors/formats.ts"
import { PendingError, UnreadableAnswerError } from "../core/decision.ts"
import { ActionFailure, type ActionFailed } from "./action-result.ts"

const serverFields = (error: AppError): Readonly<Record<string, string>> =>
  Object.fromEntries((error.fields ?? []).map((field) => [formPath(field.path), field.message]))

/**
 * Why `failure` stopped a run, as `run`'s result: its refusal, the action's own error by key, invalid input with its
 * fields worded by `fieldsOf` (the server's words without it), or unexpected.
 */
export function failedRun<E extends string | number>(
  failure: unknown,
  error: AppError,
  message: string,
  fieldsOf: (error: AppError) => Readonly<Record<string, string>> = serverFields,
): ActionFailed<E> {
  if (failure instanceof PendingError)
    return {
      ok: false,
      reason: ActionFailure.pending,
      message: failure.message === "" ? message : failure.message,
      error,
    }
  if (failure instanceof UnreadableAnswerError) return { ok: false, reason: ActionFailure.unreadable, message, error }
  if (failure instanceof ActionRefusedError) {
    // Spec: `pending` is the backend's 202 alone; a step its person hasn't confirmed is refused, `needs-approval`.
    return { ok: false, reason: ActionFailure.denied, message, error, decision: failure.decision }
  }
  const declared = error.declared?.key
  if (declared === undefined && error.reason === ErrorReason.validation)
    return { ok: false, reason: ActionFailure.invalid, message, error, fields: fieldsOf(error) }
  if (declared === undefined) return { ok: false, reason: ActionFailure.unexpected, message, error }
  // Workaround: a declared error's key is one of the action's `errors`, which the matched policy can't carry as `E`.
  return assumeType<ActionFailed<E>>({ ok: false, reason: declared, message, error })
}
