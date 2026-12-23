import { ErrorReason, ServiceErrorKind } from "./constants.ts"
import { isBoolean, isOneOf, isRecord, isString, valuesOf } from "./guards.ts"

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
   * line or a transport's text. `defineErrors` shows it unless `messageSource` is `catalog`.
   */
  serverMessage?: string
  /** When it may run again, as an epoch in ms, from `Retry-After` or a body's `retryAfter`. */
  retryAt?: number
}

export function isServiceError(value: unknown): value is ServiceError {
  return (
    isRecord(value) &&
    isString(value.kind) &&
    isOneOf(valuesOf(ServiceErrorKind), value.kind) &&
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
