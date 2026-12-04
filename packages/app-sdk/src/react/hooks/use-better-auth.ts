"use client"

import { useMemo } from "react"

import {
  betterAuthSession,
  type BetterAuthSessionData,
  type BetterAuthSessionOptions,
  type BetterAuthUser,
} from "../../session/better-auth.ts"
import type { Session } from "../../session/session.ts"

export type BetterAuthSessionState<User = BetterAuthUser> = {
  data: BetterAuthSessionData<User> | undefined
  isPending?: boolean
}

/** A new `Session` comes on sign-in, sign-out, an organization switch, or a new `options` object: keep it stable. */
export function useBetterAuthSession<User = BetterAuthUser>(
  state: BetterAuthSessionState<User>,
  options?: BetterAuthSessionOptions<User>,
): Session<User> {
  const { data } = state
  return useMemo(() => betterAuthSession(data, options), [data, options])
}
