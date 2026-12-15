import type { QueryClient, QueryKey } from "@tanstack/react-query"

import { pollDelay, rateLimitedUntil } from "../refresh/rate-limit.ts"
import type { ResolvedRefresh } from "../resource/resource-types.ts"

const waits = new WeakMap<object, number>()

type ReadContext = { client: QueryClient; queryKey: QueryKey }

/**
 * Runs a query's read; a rate-limited answer records when to read again for `politeInterval`, and, when `shown` has
 * data, resolves with it, so a poll the server slowed down keeps what's on screen instead of showing an error.
 */
export async function politeRead<Value>(
  context: ReadContext,
  read: () => Promise<Value>,
  shown: () => Value | undefined = () => context.client.getQueryData<Value>(context.queryKey),
): Promise<Value> {
  const query = context.client.getQueryCache().find({ queryKey: context.queryKey, exact: true })
  try {
    const value = await read()
    if (query) waits.delete(query)
    return value
  } catch (error) {
    const until = rateLimitedUntil(error)
    if (until === undefined) throw error
    if (query) waits.set(query, until)
    const kept = shown()
    if (kept === undefined) throw error
    return kept
  }
}

/** A `refetchInterval` that waits as long as a rate-limited read was told to (`Retry-After`), then resumes. */
export function politeInterval<Query extends object>(
  interval: number | false,
): number | false | ((query: Query) => number) {
  if (interval === false) return false
  return (query) => pollDelay(interval, waits.get(query))
}

/** A rate-limited poll (429) waits as long as the server's `Retry-After`, then polls at `interval` again. */
export function refreshOptions(policy: ResolvedRefresh) {
  return {
    staleTime: policy.staleTime,
    refetchOnWindowFocus: policy.onFocus,
    refetchOnReconnect: policy.onReconnect,
    refetchInterval: politeInterval(policy.interval),
  }
}
