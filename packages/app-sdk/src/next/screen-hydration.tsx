"use client"

import { hydrate, HydrationBoundary, QueryClientContext, type DehydratedState } from "@tanstack/react-query"
import { use, useMemo, type ReactNode } from "react"

export type ScreenHydrationProps = {
  state: DehydratedState
  children?: ReactNode
}

/**
 * `HydrationBoundary` that also fills, during render, the queries already in the cache with no data yet. A layout
 * above the page creates them (a breadcrumb asking for the record's title), and TanStack would only fill them in an
 * effect: the server render and the first client render would show a spinner instead of the record.
 */
export function ScreenHydration({ state, children }: ScreenHydrationProps) {
  const client = use(QueryClientContext)
  if (!client)
    throw new Error(
      "A Next.js page from navPage or resourcePage renders inside the DataLayer: put it in a layout above.",
    )
  const ready = useMemo(() => {
    const cache = client.getQueryCache()
    const waiting = state.queries.filter((query) => {
      const existing = cache.get(query.queryHash)
      return existing !== undefined && existing.state.data === undefined
    })
    // Perf: TanStack's boundary hydrates the new queries; only those it would leave empty until an effect go here.
    if (waiting.length > 0) hydrate(client, { mutations: [], queries: waiting })
    return state
  }, [client, state])
  return <HydrationBoundary state={ready}>{children}</HydrationBoundary>
}
