"use client"

import { skipToken, useQuery } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"
import type { QueryClient } from "@tanstack/query-core"

import type { AnyApp } from "../../app/define-app.ts"
import { SessionStatus } from "../../core/constants.ts"
import { meQueryOf } from "../../query/me-query.ts"

/** Whether who the `DataLayer` acts as is known: `useMe()`. */
export type MeState = {
  readonly status: SessionStatus
  /** Why the app's `me()` failed, while `status` is `failed`. */
  readonly error: unknown
  /** Reads `me()` again. */
  readonly retry: () => void
}

const idle = { queryKey: ["app-sdk-me", null], queryFn: skipToken } as const

/** Who the `DataLayer` acts as: `given`, else what the app's `me()` answers through the cache, nobody until it does. */
export function useLayerUser(
  given: unknown,
  app: AnyApp | undefined,
  client: QueryClient,
): { user: unknown; me: MeState } {
  const asks = given === undefined && app?.me !== undefined
  const read = useQuery<unknown>(asks ? meQueryOf(app) : idle, client)
  const status = !asks
    ? SessionStatus.answered
    : read.isError
      ? SessionStatus.failed
      : read.isSuccess
        ? SessionStatus.answered
        : SessionStatus.loading
  const { refetch } = read
  const retry = useCallback(() => {
    void refetch()
  }, [refetch])
  const error: unknown = read.error ?? undefined
  const me = useMemo(() => ({ status, error, retry }), [status, error, retry])
  return { user: given === undefined ? (read.data ?? null) : given, me }
}
