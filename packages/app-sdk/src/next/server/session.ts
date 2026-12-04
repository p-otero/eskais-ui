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

/**
 * The session of the request being rendered, from its cookies and headers, read once per request: pages,
 * `generateMetadata`, layouts and route handlers all get the same one. `read` verifies the cookie or token with your
 * auth library and returns `undefined` for nobody.
 */
export function nextSession<User>(
  read: (request: NextRequestScope) => Session<User> | undefined | Promise<Session<User> | undefined>,
): () => Promise<Session<User> | undefined> {
  return cache(async () => read({ cookies: await cookies(), headers: await headers() }))
}

export type NextPermissionSession<User, Claims> = {
  /** The request's session, once per request, for `navPage`, route handlers and server components. */
  getSession: () => Promise<PermissionSession<User, Claims> | undefined>
  /** What a server component passes the browser's provider, for `usePermissionSession`: the user and the claims. */
  payload: () => Promise<SessionPayload<User, Claims> | null>
}

/**
 * A request's session over `definePermissions`: `read` loads the user and the claims (a role, the grants a backend
 * sent) from the cookies or the token, the rules answer on the server, and `payload` hands the same claims to the
 * browser, where `usePermissionSession` rebuilds the session so hidden buttons and routes agree with the server.
 */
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
