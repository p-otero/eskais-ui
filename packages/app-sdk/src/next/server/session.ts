import { cookies, headers } from "next/headers"
import { cache } from "react"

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
