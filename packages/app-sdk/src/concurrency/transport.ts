import { ErrorReason, ServiceErrorKind, VersionRead, VersionSend } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import type { ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"

/**
 * How a stale write comes back: `precondition` is a 412 without the record, which the form reads again;
 * `current` is a 409 with the server's record in the body.
 */
export const VersionConflict = { precondition: "precondition", current: "current" } as const
export type VersionConflict = (typeof VersionConflict)[keyof typeof VersionConflict]

export type VersionTransport = {
  read: VersionRead
  send: VersionSend
  /** The row's version field, and the body field it goes back in with `VersionSend.field`. Default `version`. */
  field?: string
  /** Default: a 412, or a 409 that carries the record, is stale. */
  conflict?: VersionConflict
  /** The body field holding the server's record in a 409. Default `current`. */
  current?: string
  /** Sends `If-Match: "3"` rather than `3`, as Spring Data REST's `ETag` reads it. */
  quote?: boolean
}

/** `If-Match` with the `ETag` a read answered (or the row's `field`); a stale write gets a 412. */
export function ifMatchVersion(options: Omit<VersionTransport, "send" | "read"> & { read?: VersionRead } = {}) {
  return {
    read: VersionRead.etag,
    conflict: VersionConflict.precondition,
    ...options,
    send: VersionSend.ifMatch,
  } satisfies VersionTransport
}

/** The row's `field` goes back in the body; a stale write gets a 409 with the server's record in `current`. */
export function bodyVersion(field = "version", options: { conflict?: VersionConflict; current?: string } = {}) {
  return {
    read: VersionRead.field,
    conflict: VersionConflict.current,
    ...options,
    field,
    send: VersionSend.field,
  } satisfies VersionTransport
}

export function ifMatchValue(version: Version, transport: VersionTransport | undefined): string {
  const text = String(version)
  return transport?.quote === true && !text.startsWith('"') && !text.startsWith("W/") ? `"${text}"` : text
}

/**
 * The failure of a write that sent its version, as an `editConflict` when `transport` says it's stale, with the
 * server's record from the body when there is one; `undefined` when it isn't a stale write.
 */
export function staleWrite(
  error: ServiceError,
  body: unknown,
  transport: VersionTransport | undefined,
): ServiceError | undefined {
  const field = transport?.current ?? "current"
  const record = isRecord(body) && field in body ? body[field] : undefined
  const precondition = error.status === 412 && transport?.conflict !== VersionConflict.current
  const current =
    error.status === 409 &&
    transport?.conflict !== VersionConflict.precondition &&
    (record !== undefined || transport?.conflict === VersionConflict.current)
  if (!precondition && !current) return undefined
  if (error.reason !== undefined && error.reason !== ErrorReason.editConflict && error.reason !== ErrorReason.conflict)
    return undefined
  return {
    ...error,
    kind: ServiceErrorKind.conflict,
    reason: ErrorReason.editConflict,
    ...(record === undefined ? {} : { current: record }),
  }
}
