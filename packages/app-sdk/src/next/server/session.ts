import { cookies, headers } from "next/headers"
import { cache } from "react"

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
