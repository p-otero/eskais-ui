import { isNumber, isRecord, isText } from "../core/guards.ts"
import type { Session } from "./session.ts"

const identityFields = ["id", "uid", "sub", "userId", "email"] as const

const identity = (value: unknown) => (isText(value) ? value : isNumber(value) ? String(value) : undefined)

function userKey(user: unknown): string | null {
  const direct = identity(user)
  if (direct !== undefined) return direct
  if (!isRecord(user)) return null
  for (const field of identityFields) {
    const value = identity(user[field])
    if (value !== undefined) return value
  }
  return null
}

/** `null` for each part the session doesn't have. */
export type SessionScope = readonly [tenant: string | null, user: string | null]

type ScopedSession = { user?: Session["user"]; tenant?: string | undefined }

/** The session's active tenant. */
export function tenantOf(session: ScopedSession | undefined): string | undefined {
  return session?.tenant
}

/** Whether something of `tenant` (none, for an app without tenants) is in reach of `session`; anything is without one. */
export function inTenant(session: ScopedSession | undefined, tenant: string | undefined): boolean {
  return session === undefined || tenantOf(session) === tenant
}

/** The user is read by `id`, `uid`, `sub`, `userId` or `email`, in that order. */
export function sessionScope(session: ScopedSession | undefined): SessionScope {
  return [tenantOf(session) ?? null, userKey(session?.user)]
}

/** A read's key for one person: its own key, then their tenant and user. Every reader keys it so, for one request. */
export const scopedKey = (key: readonly unknown[], session: ScopedSession | undefined): readonly unknown[] => [
  ...key,
  sessionScope(session),
]

/** The user part of the scope alone, for what belongs to the person across tenants (the tenants they belong to). */
export function userScope(session: ScopedSession | undefined): string | null {
  return userKey(session?.user)
}
