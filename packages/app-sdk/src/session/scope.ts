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
export type SessionScope = readonly [organization: string | null, user: string | null]

/** The user is read by `id`, `uid`, `sub`, `userId` or `email`, in that order. */
export function sessionScope(
  session: { user?: Session["user"]; organization?: Session["organization"] } | undefined,
): SessionScope {
  return [session?.organization ?? null, userKey(session?.user)]
}
