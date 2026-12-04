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

/** Who a session is, for cache keys: its organization and its user, `null` for each when there's none. */
export type SessionScope = readonly [organization: string | null, user: string | null]

/**
 * Who a cached read belongs to: the session's organization and user (by `id`, `uid`, `sub`, `userId` or `email`).
 * Query keys carry it, so another user never reads the previous one's rows.
 */
export function sessionScope(
  session: { user?: Session["user"]; organization?: Session["organization"] } | undefined,
): SessionScope {
  return [session?.organization ?? null, userKey(session?.user)]
}
