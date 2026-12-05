import { redirect } from "next/navigation"

import { nextParam, safeNextPath, signInHref } from "../../backend/next-path.ts"
import type { Session } from "../../session/session.ts"
import type { SearchParams } from "./page.tsx"

export type SessionGuardOptions = {
  /** `/sign-in` by default. */
  signIn?: string
  /** Where signing in goes without a `next`: `/` by default. */
  home?: string
}

export type SessionGuard<S> = {
  /** The session, or a redirect to the sign-in page with `next` set to `path`. */
  requireSession(path: string): Promise<S>
  /**
   * For the sign-in page: redirects a signed-in person to `next` or `home`, and otherwise resolves with where signing
   * in should go. `next` never leaves the app's origin.
   */
  signInPage(searchParams: SearchParams | Promise<SearchParams>): Promise<string>
}

/** A session with a user. */
export function isSignedIn(session: Session | null | undefined): boolean {
  return session !== undefined && session !== null && session.user !== null && session.user !== undefined
}

export function nextSessionGuard<S extends Session>(
  getSession: () => Promise<S | undefined>,
  options: SessionGuardOptions = {},
): SessionGuard<S> {
  const signIn = options.signIn ?? "/sign-in"
  const home = options.home ?? "/"
  return {
    async requireSession(path) {
      const session = await getSession()
      if (session === undefined || !isSignedIn(session)) redirect(signInHref(signIn, path))
      return session
    },
    async signInPage(searchParams) {
      const asked = safeNextPath((await searchParams)[nextParam], home)
      const next = asked === signIn || asked.startsWith(`${signIn}?`) ? home : asked
      if (isSignedIn(await getSession())) redirect(next)
      return next
    },
  }
}
