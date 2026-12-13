import { retryAtOfResponse } from "../async/retry-after.ts"
import { ErrorReason, ServiceErrorKind } from "./constants.ts"
import { isBoolean, isNumber, isRecord, isString, isText } from "./guards.ts"
import { AppActionRefusedError } from "./refusal.ts"

/** `params` are the values a code's message takes: `{ min: 8 }` for `min_length`. */
export type ServiceFieldError = {
  path: string
  message: string
  code?: string
  params?: Readonly<Record<string, unknown>>
}

export type ServiceError = {
  kind: ServiceErrorKind
  message: string
  retryable: boolean
  fields?: readonly ServiceFieldError[]
  current?: unknown
  status?: number
  cause?: unknown
  /** Set when the transport says more than `kind`. */
  reason?: ErrorReason
  /** The backend's own code, which `defineErrors({ codes })` words and classifies. */
  code?: string
  /**
   * The backend's words for a person, from a response body's `detail`, `message` or `error.message`; never a status
   * line or a transport's text. `defineErrors` shows it only where `messageSource` is `server`.
   */
  serverMessage?: string
  /** When it may run again, as an epoch in ms, from `Retry-After` or a body's `retryAfter`. */
  retryAt?: number
}

const kinds = new Set<string>(Object.values(ServiceErrorKind))

export function isServiceError(value: unknown): value is ServiceError {
  return (
    isRecord(value) &&
    isString(value.kind) &&
    kinds.has(value.kind) &&
    isString(value.message) &&
    isBoolean(value.retryable)
  )
}

/** `toServiceError` reads its `error` back unchanged. */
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

export function kindOfStatus(status: number): ServiceErrorKind {
  if (status === 400 || status === 422) return ServiceErrorKind.validation
  if (status === 401 || status === 403 || status === 419) return ServiceErrorKind.forbidden
  if (status === 404 || status === 410) return ServiceErrorKind.notFound
  if (status === 409 || status === 412) return ServiceErrorKind.conflict
  return ServiceErrorKind.server
}

function text(value: unknown) {
  return isText(value) ? value : undefined
}

const reasons = new Set<string>(Object.values(ErrorReason))

export function isErrorReason(value: unknown): value is ErrorReason {
  return isString(value) && reasons.has(value)
}

function reasonOfStatus(status: number): ErrorReason | undefined {
  if (status === 401) return ErrorReason.unauthorized
  // Spec: 419 is Laravel's expired session or CSRF token, outside the HTTP registry.
  if (status === 419) return ErrorReason.sessionExpired
  if (status === 408 || status === 504) return ErrorReason.timeout
  if (status === 429) return ErrorReason.rateLimited
  return undefined
}

const reasonOfKind: Record<ServiceErrorKind, ErrorReason> = {
  [ServiceErrorKind.validation]: ErrorReason.validation,
  [ServiceErrorKind.conflict]: ErrorReason.conflict,
  [ServiceErrorKind.forbidden]: ErrorReason.forbidden,
  [ServiceErrorKind.notFound]: ErrorReason.notFound,
  [ServiceErrorKind.network]: ErrorReason.network,
  [ServiceErrorKind.server]: ErrorReason.server,
  [ServiceErrorKind.aborted]: ErrorReason.aborted,
}

/** Its `reason`, else the one its status and kind tell (a 401 is `unauthorized`, a 429 `rate-limited`). */
export function reasonOf(error: ServiceError): ErrorReason {
  if (error.reason !== undefined) return error.reason
  const byStatus = error.status === undefined ? undefined : reasonOfStatus(error.status)
  return byStatus ?? reasonOfKind[error.kind]
}

function fieldEntry(entry: unknown): ServiceFieldError | undefined {
  if (!isRecord(entry)) return undefined
  const path =
    text(entry.field) ??
    text(entry.path) ??
    text(entry.name) ??
    text(entry.pointer) ??
    text(entry.property) ??
    text(entry.propertyPath)
  const message = text(entry.defaultMessage) ?? text(entry.message) ?? text(entry.reason) ?? text(entry.detail)
  if (path === undefined || message === undefined) return undefined
  const code = text(entry.code)
  const params = isRecord(entry.params) ? entry.params : isRecord(entry.meta) ? entry.meta : undefined
  return {
    path: path.replace(/^\/(?:data\/attributes\/)?/u, "").replaceAll("/", "."),
    message,
    ...(code === undefined ? {} : { code }),
    ...(params === undefined ? {} : { params }),
  }
}

/**
 * Reads Spring's `errors`/`fieldErrors` and constraint violations, RFC 9457 `invalid-params` or `violations`, JSON:API
 * `errors[].source.pointer` and `{ fieldErrors: { name: message } }`; `undefined` for any other body.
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

const envelopeOf = (body: Record<string, unknown>) => (isRecord(body.error) ? body.error : undefined)

function serverMessageOf(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined
  return text(body.detail) ?? text(body.message) ?? text(envelopeOf(body)?.message)
}

function messageOfBody(body: unknown): string | undefined {
  if (!isRecord(body)) return text(body)
  return serverMessageOf(body) ?? text(body.title) ?? text(body.error)
}

function codeOfBody(body: unknown, said: unknown): string | undefined {
  if (!isRecord(body)) return undefined
  return text(body.code) ?? (isErrorReason(said) ? undefined : text(said)) ?? text(envelopeOf(body)?.code)
}

export function httpServiceError(status: number, body: unknown, statusText?: string, headers?: Headers): ServiceError {
  const kind = kindOfStatus(status)
  const retryAt = retryAtOfResponse(headers, body)
  const fields = fieldErrorsOf(body)
  const message = messageOfBody(body) ?? text(statusText) ?? `Request failed with status ${String(status)}`
  const said = isRecord(body) ? body.reason : undefined
  const reason = isErrorReason(said) ? said : reasonOfStatus(status)
  const code = codeOfBody(body, said)
  const serverMessage = serverMessageOf(body)
  return serviceError(kind, message, {
    status,
    ...(reason === undefined ? {} : { reason }),
    ...(code === undefined ? {} : { code }),
    ...(serverMessage === undefined ? {} : { serverMessage }),
    ...(retryAt === undefined ? {} : { retryAt }),
    ...(fields ? { fields } : {}),
    ...(kind === ServiceErrorKind.conflict && isRecord(body) && "current" in body ? { current: body.current } : {}),
    cause: body,
  })
}

export async function problemDetailError(response: Response): Promise<ServiceFailure> {
  let body: unknown
  try {
    const raw = await response.text()
    body = raw === "" ? undefined : JSON.parse(raw)
  } catch {
    body = undefined
  }
  return new ServiceFailure(httpServiceError(response.status, body, response.statusText, response.headers))
}

function isAbort(error: unknown) {
  return (
    (error instanceof DOMException && error.name === "AbortError") || (isRecord(error) && error.name === "AbortError")
  )
}

// Spec: fetch rejects with a TypeError when no answer came, worded by Chrome, Node, Safari, Firefox or whatwg-fetch;
// any other TypeError is a bug, not the network.
const fetchFailure =
  /^(?:failed to fetch|fetch failed|load failed|networkerror when attempting|network request failed)/iu

function isFetchFailure(error: unknown): error is TypeError {
  return error instanceof TypeError && fetchFailure.test(error.message)
}

function isTimeout(error: unknown) {
  return (error instanceof DOMException || isRecord(error)) && error.name === "TimeoutError"
}

/**
 * A `ServiceFailure` or `ServiceError` as it is, an abort as `aborted`, a timeout and fetch's `TypeError` as `network`,
 * an HTTP `status` by `kindOfStatus`, anything else as `server` with the `unknown` reason.
 */
export function toServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceFailure) return error.error
  if (isServiceError(error)) return error
  if (error instanceof AppActionRefusedError)
    return serviceError(ServiceErrorKind.forbidden, error.reason ?? error.text, {
      reason: ErrorReason.forbidden,
      cause: error,
    })
  if (isTimeout(error))
    return serviceError(ServiceErrorKind.network, "The request timed out.", {
      reason: ErrorReason.timeout,
      cause: error,
    })
  if (isAbort(error)) return serviceError(ServiceErrorKind.aborted, "The request was cancelled.", { cause: error })
  if (isFetchFailure(error)) return serviceError(ServiceErrorKind.network, error.message, { cause: error })
  if (isRecord(error) || error instanceof Error) {
    const record: Record<string, unknown> = isRecord(error) ? error : {}
    const status = isNumber(record.status) ? record.status : undefined
    const message = error instanceof Error ? error.message : (messageOfBody(error) ?? "Something went wrong.")
    if (status !== undefined) {
      const body = record.body ?? record.data
      const { serverMessage: _ownMessage, ...fromBody } = httpServiceError(status, body ?? record, message)
      const serverMessage = serverMessageOf(body)
      return {
        ...fromBody,
        message: messageOfBody(body) ?? message,
        ...(serverMessage === undefined ? {} : { serverMessage }),
        cause: error,
      }
    }
    const fields = fieldErrorsOf(record)
    return serviceError(fields ? ServiceErrorKind.validation : ServiceErrorKind.server, message, {
      ...(fields ? { fields } : { reason: ErrorReason.unknown }),
      cause: error,
    })
  }
  return serviceError(ServiceErrorKind.server, text(error) ?? "Something went wrong.", {
    reason: ErrorReason.unknown,
    cause: error,
  })
}
