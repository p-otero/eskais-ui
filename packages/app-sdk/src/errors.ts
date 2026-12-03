import { ServiceErrorKind } from "./constants.ts"
import { isBoolean, isNumber, isRecord, isString, isText } from "./guards.ts"

export type ServiceFieldError = { path: string; message: string; code?: string }

/** Any failure of a service, normalized: what kind, what to tell the person, and whether a retry may pass. */
export type ServiceError = {
  kind: ServiceErrorKind
  /** For the person; it may come from the server. */
  message: string
  /** Network failures and 5xx may pass on a retry; validation, forbidden or conflict fail the same way again. */
  retryable: boolean
  /** Per field, for a form's `FormServerError`. */
  fields?: readonly ServiceFieldError[]
  /** In a conflict: the row as the server holds it now. */
  current?: unknown
  /** The HTTP status, when there was one. */
  status?: number
  cause?: unknown
}

const kinds = new Set<string>(Object.values(ServiceErrorKind))

/** Whether a value already is a `ServiceError`. */
export function isServiceError(value: unknown): value is ServiceError {
  return (
    isRecord(value) &&
    isString(value.kind) &&
    kinds.has(value.kind) &&
    isString(value.message) &&
    isBoolean(value.retryable)
  )
}

/**
 * A `ServiceError` you can throw: services and adapters reject with it, so `toServiceError` gets the same object
 * back, and `status` and `retryable` stay readable by retry rules (`isTransientError` from `server-data`).
 */
export class ServiceFailure extends Error {
  override name = "ServiceFailure"
  readonly error: ServiceError
  readonly kind: ServiceErrorKind
  readonly retryable: boolean
  readonly status: number | undefined
  readonly fields: readonly ServiceFieldError[] | undefined

  constructor(error: ServiceError) {
    super(error.message, { cause: error.cause })
    this.error = error
    this.kind = error.kind
    this.retryable = error.retryable
    this.status = error.status
    this.fields = error.fields
  }
}

export function serviceError(
  kind: ServiceErrorKind,
  message: string,
  extra: Partial<Omit<ServiceError, "kind" | "message">> = {},
): ServiceError {
  return { kind, message, retryable: retryableKind(kind, extra.status), ...extra }
}

function retryableKind(kind: ServiceErrorKind, status?: number) {
  if (kind === ServiceErrorKind.network) return true
  if (kind !== ServiceErrorKind.server) return false
  return status === undefined || status >= 500 || status === 408 || status === 425 || status === 429
}

/** The kind an HTTP status means. */
export function kindOfStatus(status: number): ServiceErrorKind {
  if (status === 400 || status === 422) return ServiceErrorKind.validation
  if (status === 401 || status === 403) return ServiceErrorKind.forbidden
  if (status === 404 || status === 410) return ServiceErrorKind.notFound
  if (status === 409 || status === 412) return ServiceErrorKind.conflict
  return ServiceErrorKind.server
}

function text(value: unknown) {
  return isText(value) ? value : undefined
}

function fieldEntry(entry: unknown): ServiceFieldError | undefined {
  if (!isRecord(entry)) return undefined
  const path = text(entry.field) ?? text(entry.path) ?? text(entry.name) ?? text(entry.pointer) ?? text(entry.property)
  const message = text(entry.defaultMessage) ?? text(entry.message) ?? text(entry.reason) ?? text(entry.detail)
  if (path === undefined || message === undefined) return undefined
  const code = text(entry.code)
  return {
    path: path.replace(/^\/(?:data\/attributes\/)?/u, "").replaceAll("/", "."),
    message,
    ...(code === undefined ? {} : { code }),
  }
}

/**
 * Field errors from the shapes servers send: Spring's `errors`/`fieldErrors` (`field`, `defaultMessage`), RFC 9457
 * `invalid-params` or `violations`, JSON:API `errors[].source.pointer`, and `{ fieldErrors: { name: message } }`.
 */
export function fieldErrorsOf(body: unknown): ServiceFieldError[] | undefined {
  if (!isRecord(body)) return undefined
  const lists = [body.errors, body.fieldErrors, body["invalid-params"], body.violations]
  const found: ServiceFieldError[] = []
  for (const list of lists) {
    if (Array.isArray(list)) {
      const entries: readonly unknown[] = list
      for (const entry of entries) {
        const source = isRecord(entry) && isRecord(entry.source) ? { ...entry, ...entry.source } : entry
        const field = fieldEntry(source)
        if (field) found.push(field)
      }
    } else if (isRecord(list)) {
      for (const [path, message] of Object.entries(list)) {
        const values: readonly unknown[] = Array.isArray(message) ? message : [message]
        const first = values[0]
        if (isString(first)) found.push({ path, message: first })
      }
    }
  }
  return found.length > 0 ? found : undefined
}

function messageOfBody(body: unknown): string | undefined {
  if (!isRecord(body)) return text(body)
  return text(body.detail) ?? text(body.message) ?? text(body.title) ?? text(body.error)
}

/** A `ServiceError` from an HTTP status and the response's body (RFC 9457 `ProblemDetail`, Spring, JSON:API…). */
export function httpServiceError(status: number, body: unknown, statusText?: string): ServiceError {
  const kind = kindOfStatus(status)
  const fields = fieldErrorsOf(body)
  const message = messageOfBody(body) ?? text(statusText) ?? `Request failed with status ${String(status)}`
  return serviceError(kind, message, {
    status,
    ...(fields ? { fields } : {}),
    ...(kind === ServiceErrorKind.conflict && isRecord(body) && "current" in body ? { current: body.current } : {}),
    cause: body,
  })
}

/** Reads a failed response's body and rejects-ready `ServiceFailure`: `throw await problemDetailError(response)`. */
export async function problemDetailError(response: Response): Promise<ServiceFailure> {
  let body: unknown
  try {
    const raw = await response.text()
    body = raw === "" ? undefined : JSON.parse(raw)
  } catch {
    body = undefined
  }
  return new ServiceFailure(httpServiceError(response.status, body, response.statusText))
}

function isAbort(error: unknown) {
  return (
    (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError")) ||
    (isRecord(error) && error.name === "AbortError")
  )
}

/**
 * Normalizes anything a service threw: a `ServiceFailure` or `ServiceError` comes back as it is, an abort is
 * `aborted`, fetch's `TypeError` is `network`, an object with an HTTP `status` maps by status (`400`/`422`
 * validation, `401`/`403` forbidden, `404` not found, `409`/`412` conflict, the rest server), and anything else is a
 * `server` error with its message.
 */
export function toServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceFailure) return error.error
  if (isServiceError(error)) return error
  if (isAbort(error)) return serviceError(ServiceErrorKind.aborted, "The request was cancelled.", { cause: error })
  if (error instanceof TypeError) return serviceError(ServiceErrorKind.network, error.message, { cause: error })
  if (isRecord(error) || error instanceof Error) {
    const record: Record<string, unknown> = isRecord(error) ? error : {}
    const status = isNumber(record.status) ? record.status : undefined
    const message = error instanceof Error ? error.message : (messageOfBody(error) ?? "Something went wrong.")
    if (status !== undefined) {
      const fromBody = httpServiceError(status, record.body ?? record.data ?? record, message)
      return { ...fromBody, message: messageOfBody(record.body ?? record.data) ?? message, cause: error }
    }
    const fields = fieldErrorsOf(record)
    return serviceError(fields ? ServiceErrorKind.validation : ServiceErrorKind.server, message, {
      ...(fields ? { fields } : {}),
      cause: error,
    })
  }
  return serviceError(ServiceErrorKind.server, text(error) ?? "Something went wrong.", { cause: error })
}
