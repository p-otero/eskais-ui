import { ServiceErrorKind } from "../core/constants.ts"
import { ActionRefusedError, refusalText } from "../core/decision.ts"
import { reasonOf, toServiceError } from "../core/errors.ts"
import { errorsEn } from "../i18n/catalog-en-parts.ts"
import { ownLookup } from "../i18n/current-locale.ts"
import { resolveText, type Locale } from "../i18n/locale.ts"
import type { AppError, Errors } from "./define-errors.ts"

const english = { errors: errorsEn }

const transport = new Set<string>([ServiceErrorKind.network, ServiceErrorKind.aborted])

/**
 * The sentence for `error` without an app's policy, as `app.as(user).run` words it: a refusal's reason, the action's
 * own message for a declared error, the server's sentence, the message of an `Error` the app's own code threw, else
 * the catalog's for its reason.
 */
export function plainErrorText(error: AppError, locale?: Locale): string {
  const { cause } = error
  if (cause instanceof ActionRefusedError) return cause.decision.reason || refusalText(cause)
  const declared = error.declared?.message
  if (declared !== undefined) return resolveText(declared, locale)
  if (error.serverMessage !== undefined) return error.serverMessage
  if (cause instanceof Error && cause.message !== "" && !transport.has(error.kind)) return cause.message
  const key = `errors.${error.reason}`
  return ownLookup(english, locale, key) ?? key
}

export function classifyError(raw: unknown, errors: Errors | undefined): AppError {
  if (errors) return errors.classify(raw)
  const error = toServiceError(raw)
  return { ...error, reason: reasonOf(error) }
}
