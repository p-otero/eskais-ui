"use client"

import { useMemo } from "react"

import {
  betterAuthSession,
  type BetterAuthSessionData,
  type BetterAuthSessionOptions,
  type BetterAuthUser,
} from "../../session/better-auth.ts"
import type { Session } from "../../session/session.ts"

/** What `authClient.useSession()` returns in Better Auth's React client (`better-auth/react`). */
export type BetterAuthSessionState<User = BetterAuthUser> = {
  data: BetterAuthSessionData<User> | undefined
  isPending?: boolean
}

/**
 * The signed-in person as a `Session`, from what `authClient.useSession()` returns: pass it to `DataLayer`. A new
 * one comes when they sign in or out or switch organization; keep `options` outside the component.
 */
export function useBetterAuthSession<User = BetterAuthUser>(
  state: BetterAuthSessionState<User>,
  options?: BetterAuthSessionOptions<User>,
): Session<User> {
  const { data } = state
  return useMemo(() => betterAuthSession(data, options), [data, options])
}
