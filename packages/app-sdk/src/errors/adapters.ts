import { ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import { fieldErrorsOf, httpServiceError, isErrorReason, serviceError, type ServiceError } from "../core/errors.ts"
import { isNumber, isRecord, isString, isText } from "../core/guards.ts"
import { retryAtOfResponse } from "../async/retry-after.ts"

/**
 * Turns what a transport threw into a `ServiceError`, or `undefined` when it isn't its shape, so the next adapter (and
 * then `toServiceError`) reads it.
 */
export type ErrorAdapter = (raw: unknown) => ServiceError | undefined

const kindOfReason: Record<ErrorReason, ServiceErrorKind> = {
  [ErrorReason.network]: ServiceErrorKind.network,
  [ErrorReason.timeout]: ServiceErrorKind.network,
  [ErrorReason.unauthorized]: ServiceErrorKind.forbidden,
  [ErrorReason.sessionExpired]: ServiceErrorKind.forbidden,
  [ErrorReason.forbidden]: ServiceErrorKind.forbidden,
  [ErrorReason.notFound]: ServiceErrorKind.notFound,
  [ErrorReason.conflict]: ServiceErrorKind.conflict,
  [ErrorReason.editConflict]: ServiceErrorKind.conflict,
  [ErrorReason.validation]: ServiceErrorKind.validation,
  [ErrorReason.rateLimited]: ServiceErrorKind.server,
  [ErrorReason.server]: ServiceErrorKind.server,
  [ErrorReason.unknown]: ServiceErrorKind.server,
  [ErrorReason.aborted]: ServiceErrorKind.aborted,
}

const retriedReasons = new Set<ErrorReason>([
  ErrorReason.network,
  ErrorReason.timeout,
  ErrorReason.rateLimited,
  ErrorReason.server,
])

/** A `ServiceError` for a reason, with the kind the rest of the App SDK reads: `appError(ErrorReason.sessionExpired)`. */
export function appError(
  reason: ErrorReason,
  message: string = reason,
  extra: Partial<Omit<ServiceError, "kind" | "message" | "reason">> = {},
): ServiceError {
  return serviceError(kindOfReason[reason], message, { retryable: retriedReasons.has(reason), reason, ...extra })
}

/**
 * A fetch `Response` thrown as it is (`if (!response.ok) throw response`): its status classifies it. The body isn't
 * read, since it may be read already; throw `await problemDetailError(response)` for its message and field errors.
 */
export const responseErrors: ErrorAdapter = (raw) =>
  raw instanceof Response ? httpServiceError(raw.status, undefined, raw.statusText, raw.headers) : undefined

// Spec: Firebase's FunctionsErrorCode (gRPC canonical codes) and the Auth codes that mean "sign in again".
const firebaseReasons: Readonly<Record<string, ErrorReason>> = {
  cancelled: ErrorReason.aborted,
  unknown: ErrorReason.unknown,
  "invalid-argument": ErrorReason.validation,
  "out-of-range": ErrorReason.validation,
  "failed-precondition": ErrorReason.conflict,
  "deadline-exceeded": ErrorReason.timeout,
  "not-found": ErrorReason.notFound,
  "already-exists": ErrorReason.conflict,
  aborted: ErrorReason.conflict,
  "permission-denied": ErrorReason.forbidden,
  "resource-exhausted": ErrorReason.rateLimited,
  unimplemented: ErrorReason.server,
  internal: ErrorReason.server,
  unavailable: ErrorReason.network,
  "data-loss": ErrorReason.server,
  unauthenticated: ErrorReason.unauthorized,
  "network-request-failed": ErrorReason.network,
  "too-many-requests": ErrorReason.rateLimited,
  "requires-recent-login": ErrorReason.sessionExpired,
  "user-token-expired": ErrorReason.sessionExpired,
  "id-token-expired": ErrorReason.sessionExpired,
  "user-disabled": ErrorReason.forbidden,
}

const firebasePrefix = /^(?:functions|auth|firestore|storage)\//u

/**
 * Firebase's errors: a callable function's `HttpsError` (`functions/unauthenticated`), Auth's
 * (`auth/requires-recent-login` is `session-expired`, `auth/network-request-failed` is `network`) and Firestore's.
 * A callable's `details.reason` wins when it's an `ErrorReason`, and is kept as the `code` otherwise
 * (`details: { reason: "card_declined" }`); `details` may carry field errors.
 */
export const firebaseErrors: ErrorAdapter = (raw) => {
  if (!isRecord(raw) || !isString(raw.code) || !firebasePrefix.test(raw.code) || raw.name === "ServiceFailure")
    return undefined
  const bare = raw.code.replace(firebasePrefix, "")
  const details = raw.details
  const said = isRecord(details) ? details.reason : undefined
  const reason = isErrorReason(said) ? said : (firebaseReasons[bare] ?? ErrorReason.unknown)
  const fields = fieldErrorsOf(details)
  const code = isText(said) && !isErrorReason(said) ? said : undefined
  const status = isRecord(details) && isNumber(details.status) ? details.status : undefined
  const retryAt = retryAtOfResponse(undefined, details)
  return appError(reason, isText(raw.message) ? raw.message : bare, {
    cause: raw,
    ...(fields ? { fields } : {}),
    ...(code === undefined ? {} : { code }),
    ...(status === undefined ? {} : { status }),
    ...(retryAt === undefined ? {} : { retryAt }),
  })
}
