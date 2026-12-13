import { cookies, headers } from "next/headers"
import { cache } from "react"

import {
  sessionPayload,
  type Operations,
  type Permissions,
  type PermissionSession,
  type PermissionSessionOptions,
  type SessionPayload,
} from "../../permissions/permissions.ts"
import type { Session } from "../../session/session.ts"

export type NextRequestScope = {
  cookies: Awaited<ReturnType<typeof cookies>>
  headers: Awaited<ReturnType<typeof headers>>
}

/** `read` runs once per request; it returns `undefined` for nobody. */
export function nextSession<User>(
  read: (request: NextRequestScope) => Session<User> | undefined | Promise<Session<User> | undefined>,
): () => Promise<Session<User> | undefined> {
  return cache(async () => read({ cookies: await cookies(), headers: await headers() }))
}

export type NextPermissionSession<User, Claims> = {
  /** Read once per request. */
  getSession: () => Promise<PermissionSession<User, Claims> | undefined>
  /** JSON for `usePermissionSession` in the browser. */
  payload: () => Promise<SessionPayload<User, Claims> | null>
}

/** `read` runs once per request. */
export function nextPermissionSession<Ops extends Operations, Claims, User>(
  permissions: Permissions<Ops, Claims>,
  read: (
    request: NextRequestScope,
  ) => PermissionSessionOptions<User, Claims> | undefined | Promise<PermissionSessionOptions<User, Claims> | undefined>,
): NextPermissionSession<User, Claims> {
  const getSession = cache(async () => {
    const given = await read({ cookies: await cookies(), headers: await headers() })
    return given === undefined ? undefined : permissions.session(given)
  })
  return { getSession, payload: async () => sessionPayload(await getSession()) }
}
