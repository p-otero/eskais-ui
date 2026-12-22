"use client"

import { useMemo } from "react"

import {
  betterAuthUser,
  type BetterAuthSessionData,
  type BetterAuthSessionOptions,
  type BetterAuthUser,
} from "../../session/better-auth.ts"

export type BetterAuthSessionState<User = BetterAuthUser> = {
  data: BetterAuthSessionData<User> | undefined
  isPending?: boolean
}

/**
 * `betterAuthUser` over `authClient.useSession()`, for `DataLayer`'s `user`. A new user comes on sign-in, sign-out, a
 * role change or a new `options` object: keep it stable.
 */
export function useBetterAuthUser<User = BetterAuthUser>(
  state: BetterAuthSessionState<User>,
  permissions: Readonly<Record<string, string>>,
  options?: BetterAuthSessionOptions<User>,
): (User & { readonly permissions: readonly string[] }) | null {
  const { data } = state
  return useMemo(() => betterAuthUser(data, permissions, options), [data, permissions, options])
}
