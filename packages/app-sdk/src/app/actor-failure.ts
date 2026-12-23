import { failedRun } from "../action/failed-run.ts"
import type { ActionFailed } from "../action/action-result.ts"
import { type AppError } from "../errors/define-errors.ts"
import { classifyError, plainErrorText } from "../errors/plain-error.ts"
import type { Locale } from "../i18n/locale.ts"

/**
 * Why an actor's run failed, worded without an app's policy: `declared` matches the action's own `errors`, the keys
 * `E`.
 */
export function actorFailure<E extends string | number = string>(
  failure: unknown,
  declared: ((error: AppError) => AppError) | undefined,
  locale: Locale | undefined,
): ActionFailed<E> {
  const classified = classifyError(failure, undefined)
  const error = declared ? declared(classified) : classified
  return failedRun<E>(failure, error, plainErrorText(error, locale))
}
