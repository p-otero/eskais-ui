import {
  hashKey,
  type DefaultedInfiniteQueryObserverOptions,
  type DefaultedQueryObserverOptions,
  type InfiniteData,
  type InfiniteQueryObserverOptions,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query"

import { Operation, PagePositionKind } from "../core/constants.ts"
import type { Page, PagePosition, Query, SortSpec } from "../core/contracts.ts"
import { firstPosition, nextPosition } from "../core/feed-position.ts"
import type { Errors } from "../errors/define-errors.ts"
import { listPage, type ResourceSummarized } from "../resource/resource-summary.ts"
import type { ResolvedRefresh, Resource } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { resourceFeedKey } from "./keys.ts"
import { politeInterval, politeRead, refreshOptions } from "./polling.ts"

const feedMeta = { serverData: "feed" }
const noShownPage = () => undefined

export type FeedData<T> = InfiniteData<Page<T>, PagePosition>

export type BuiltFeed<T> = {
  queryKey: QueryKey
  queryHash: string
  options: DefaultedInfiniteQueryObserverOptions<Page<T>, Error, FeedData<T>, QueryKey, PagePosition>
  readFirst: (signal: AbortSignal) => Promise<Page<T>>
}

export function sameFeedPolicy(a: ResolvedRefresh, b: ResolvedRefresh): boolean {
  return (
    a.onFocus === b.onFocus &&
    a.onReconnect === b.onReconnect &&
    a.interval === b.interval &&
    a.staleTime === b.staleTime
  )
}

export function makeFeedConfig<T, Id, F, S>(
  client: QueryClient,
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  filter: Partial<F> | undefined,
  search: string | undefined,
  sort: readonly SortSpec[] | undefined,
  size: number,
  enabled: boolean,
  policy: ResolvedRefresh,
  session: Session | undefined,
  errors: Errors,
): BuiltFeed<T> {
  const cursor = resource.service.capabilities.position === PagePositionKind.cursor
  const base: Omit<Query<F>, "position"> = {
    filter: resource.filterOf(filter ?? {}),
    search: search === undefined || search === "" ? undefined : search,
    sort: sort ?? resource.defaultSort,
    size,
  }
  const queryKey = resourceFeedKey(resource, sessionScope(session), base)
  const readPage = (position: PagePosition, signal: AbortSignal) =>
    errors.run((call) => listPage(resource, { ...base, position }, call), {
      operation: Operation.query,
      signal,
      session,
    })
  const infiniteOptions: InfiniteQueryObserverOptions<Page<T>, Error, FeedData<T>, QueryKey, PagePosition> = {
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: (context) => politeRead(context, () => readPage(context.pageParam, context.signal), noShownPage),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled,
    ...refreshOptions(policy),
    refetchInterval: false,
    meta: feedMeta,
  }
  const baseDefaults = client.defaultQueryOptions<Page<T>, Error, FeedData<T>, FeedData<T>, QueryKey>({
    queryKey,
    retry: false,
    enabled,
    ...refreshOptions(policy),
    refetchInterval: false,
    meta: feedMeta,
  })
  const defaulted: DefaultedInfiniteQueryObserverOptions<Page<T>, Error, FeedData<T>, QueryKey, PagePosition> = {
    ...infiniteOptions,
    queryHash: baseDefaults.queryHash,
    refetchOnReconnect: baseDefaults.refetchOnReconnect,
    throwOnError: baseDefaults.throwOnError,
    _optimisticResults: "optimistic",
  }
  return {
    queryKey,
    queryHash: hashKey(queryKey),
    options: defaulted,
    readFirst: (signal) => readPage(firstPosition(cursor), signal),
  }
}

export function makeFeedPollOptions<T>(
  client: QueryClient,
  feedKey: QueryKey,
  interval: number | false,
  enabled: boolean,
  readFirst: (signal: AbortSignal) => Promise<Page<T>>,
): {
  queryHash: string
  options: DefaultedQueryObserverOptions<Page<T>, Error, Page<T>, Page<T>, QueryKey>
} {
  const pollKey: QueryKey = [...feedKey, "poll"]
  const shown = () => client.getQueryData<FeedData<T>>(feedKey)?.pages[0]
  const defaulted = client.defaultQueryOptions<Page<T>, Error, Page<T>, Page<T>, QueryKey>({
    queryKey: pollKey,
    queryFn: (context) => {
      const first = shown()
      // Perf: the first run takes the page the feed just read, so the first read waits a whole interval.
      if (client.getQueryData(pollKey) === undefined && first !== undefined) return first
      return politeRead(
        context,
        async () => {
          const page = await readFirst(context.signal)
          client.setQueryData<FeedData<T>>(feedKey, (data) =>
            data === undefined ? data : { ...data, pages: [page, ...data.pages.slice(1)] },
          )
          return page
        },
        shown,
      )
    },
    enabled: enabled && interval !== false,
    refetchInterval: politeInterval(interval),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  return { queryHash: hashKey(pollKey), options: defaulted }
}

export function dedupeFeedRows<T, Id, F>(resource: Resource<T, Id, F>, pages: readonly Page<T>[] | undefined): T[] {
  const seen = new Set<string>()
  return (pages ?? []).flatMap((page) =>
    page.items.filter((row) => {
      const key = resource.idKey(resource.idOf(row))
      if (seen.has(key)) return false
      seen.add(key)
      return true
    }),
  )
}
