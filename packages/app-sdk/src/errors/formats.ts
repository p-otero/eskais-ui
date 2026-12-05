import { ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import { httpServiceError, type ServiceError } from "../core/errors.ts"
import { isFunction, isRecord } from "../core/guards.ts"

/**
 * How a backend writes its errors. `auto` reads RFC 9457 problems, Spring validation and JSON:API (the default);
 * `rest` and `spring` are the presets below.
 */
export const ErrorFormat = { auto: "auto", rest: "rest", spring: "spring" } as const
export type ErrorFormat = (typeof ErrorFormat)[keyof typeof ErrorFormat]

/** The codes the presets give a status the backend sends without one. */
export const HttpErrorCode = {
  validationFailed: "validation_failed",
  versionConflict: "version_conflict",
  preconditionFailed: "precondition_failed",
  preconditionRequired: "precondition_required",
  rateLimited: "rate_limited",
} as const
export type HttpErrorCode = (typeof HttpErrorCode)[keyof typeof HttpErrorCode]

export type HttpFailure = {
  status: number
  body: unknown
  statusText?: string | undefined
  headers?: Headers | undefined
}

export type ErrorParser = (failure: HttpFailure) => ServiceError

const indexSegment = /\[(\d+)\]/gu

/** A server's field path as a form names it: `lines[2].quantity` and `/lines/2/quantity` are `lines.2.quantity`. */
export function formPath(path: string): string {
  return path
    .replace(indexSegment, ".$1")
    .replace(/^[./]+/u, "")
    .replaceAll("/", ".")
}

function withFormPaths(error: ServiceError): ServiceError {
  return error.fields
    ? { ...error, fields: error.fields.map((field) => ({ ...field, path: formPath(field.path) })) }
    : error
}

const missingVersion = (error: ServiceError): ServiceError => ({
  ...error,
  kind: ServiceErrorKind.conflict,
  reason: ErrorReason.conflict,
  retryable: false,
  code: error.code ?? HttpErrorCode.preconditionRequired,
})

const staleVersion = (error: ServiceError, code: string): ServiceError => ({
  ...error,
  kind: ServiceErrorKind.conflict,
  reason: ErrorReason.editConflict,
  code: error.code ?? code,
})

export const autoErrors: ErrorParser = ({ status, body, statusText, headers }) =>
  httpServiceError(status, body, statusText, headers)

/**
 * `{ message, code }`, a 422 with `errors: [{ field, code, message }]`, a 409 `version_conflict` with the server's
 * record in `current`, a 429 with `Retry-After`, and a 428 for a write sent without its version.
 */
export const restErrors: ErrorParser = (failure) => {
  const error = withFormPaths(autoErrors(failure))
  if (failure.status === 428) return missingVersion(error)
  if (failure.status === 412) return staleVersion(error, HttpErrorCode.preconditionFailed)
  const carriesRecord = isRecord(failure.body) && "current" in failure.body
  if (failure.status === 409 && (error.code === HttpErrorCode.versionConflict || carriesRecord))
    return staleVersion(error, HttpErrorCode.versionConflict)
  return error
}

/**
 * Spring Boot's `{ timestamp, status, error, message, path }`, Spring Data REST's 400 with `errors: [{ entity,
 * property, invalidValue, message }]`, a 412 for a stale `If-Match` and a 428 when it's missing.
 */
export const springErrors: ErrorParser = (failure) => {
  const error = withFormPaths(autoErrors(failure))
  if (failure.status === 428) return missingVersion(error)
  if (failure.status === 412) return staleVersion(error, HttpErrorCode.preconditionFailed)
  if (failure.status === 429) return { ...error, code: error.code ?? HttpErrorCode.rateLimited }
  return error
}

const parsers: Readonly<Record<ErrorFormat, ErrorParser>> = {
  [ErrorFormat.auto]: autoErrors,
  [ErrorFormat.rest]: restErrors,
  [ErrorFormat.spring]: springErrors,
}

export function errorParserOf(format: ErrorFormat | ErrorParser = ErrorFormat.auto): ErrorParser {
  return isFunction(format) ? format : parsers[format]
}

export async function readHttpFailure(response: Response): Promise<HttpFailure> {
  let body: unknown
  try {
    const raw = await response.text()
    body = raw === "" ? undefined : JSON.parse(raw)
  } catch {
    body = undefined
  }
  return { status: response.status, body, statusText: response.statusText, headers: response.headers }
}
