import { ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import type { ServiceError } from "../../core/errors.ts"
import { HttpErrorCode } from "../../errors/formats.ts"

/** The status each kind of error answers with when the service gave none. */
export const restStatus = {
  [ServiceErrorKind.validation]: 422,
  [ServiceErrorKind.conflict]: 409,
  [ServiceErrorKind.forbidden]: 403,
  [ServiceErrorKind.notFound]: 404,
  [ServiceErrorKind.network]: 502,
  [ServiceErrorKind.server]: 500,
  [ServiceErrorKind.aborted]: 499,
} as const satisfies Record<ServiceErrorKind, number>

const restCode = {
  [ServiceErrorKind.validation]: HttpErrorCode.validationFailed,
  [ServiceErrorKind.conflict]: "conflict",
  [ServiceErrorKind.forbidden]: "forbidden",
  [ServiceErrorKind.notFound]: "not_found",
  [ServiceErrorKind.network]: "bad_gateway",
  [ServiceErrorKind.server]: "server_error",
  [ServiceErrorKind.aborted]: "aborted",
} as const satisfies Record<ServiceErrorKind, string>

const statusText: Readonly<Record<number, string>> = {
  400: "Bad Request",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  412: "Precondition Failed",
  428: "Precondition Required",
  499: "Client Closed Request",
  500: "Internal Server Error",
  502: "Bad Gateway",
}

const isEditConflict = (error: ServiceError) => error.reason === ErrorReason.editConflict

/**
 * `{ message, code }`, a validation 422 with `errors: [{ field, code, message }]` and an edit conflict as a 409
 * `version_conflict` with the record in `current`: what `ErrorFormat.rest` reads.
 */
export function restErrorResponse(error: ServiceError): Response {
  const conflict = isEditConflict(error)
  const status = conflict ? 409 : (error.status ?? restStatus[error.kind])
  const code = error.code ?? (conflict ? HttpErrorCode.versionConflict : restCode[error.kind])
  const body = {
    message: error.message,
    code,
    ...(error.fields
      ? { errors: error.fields.map((field) => ({ field: field.path, code: field.code, message: field.message })) }
      : {}),
    ...(error.kind === ServiceErrorKind.conflict && error.current !== undefined ? { current: error.current } : {}),
  }
  return Response.json(body, { status })
}

/**
 * Spring Data REST's validation 400 (`errors: [{ entity, property, invalidValue, message }]`), Spring Boot's `{
 * timestamp, status, error, message, path }` for the rest, and an edit conflict as a 412: what `ErrorFormat.spring`
 * reads.
 */
export function springErrorResponse(error: ServiceError, request: { url: string }, entity = "Resource"): Response {
  if (error.kind === ServiceErrorKind.validation && error.fields) {
    const errors = error.fields.map((field) => ({
      entity,
      property: field.path,
      invalidValue: null,
      message: field.message,
    }))
    return Response.json({ errors }, { status: 400 })
  }
  const status = isEditConflict(error)
    ? 412
    : error.kind === ServiceErrorKind.validation
      ? 400
      : (error.status ?? restStatus[error.kind])
  const body = {
    timestamp: new Date().toISOString(),
    status,
    error: statusText[status] ?? "Error",
    message: error.message,
    path: new URL(request.url).pathname,
  }
  return Response.json(body, { status })
}
