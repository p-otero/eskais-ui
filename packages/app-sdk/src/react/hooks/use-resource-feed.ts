"use client"

import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryKey } from "@tanstack/react-query"
import { useMemo } from "react"

import { Operation, PagePositionKind } from "../../core/constants.ts"
import type { Page, PagePosition, Query, SortSpec } from "../../core/contracts.ts"
import { firstPosition, nextPosition } from "../../core/feed-position.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { refreshPolicy } from "../../resource/resource.ts"
import { isSummarized, listPage, type ResourceSummarized } from "../../resource/resource-summary.ts"
import type { RefreshPolicy, Resource } from "../../resource/resource-types.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { resourceFeedKey } from "../keys.ts"
import { politeInterval, politeRead } from "../polling.ts"
import { refreshOptions } from "./use-resource.ts"

const feedMeta = { serverData: "feed" }

export type UseResourceFeedOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** Default 25. */
  size?: number
  enabled?: boolean
  refresh?: RefreshPolicy
}

export type ResourceFeedState<T, S = undefined> = {
  /** Every page read so far, each row once. */
  rows: T[]
  /** The first page's, the one a poll reads again. */
  summary: S | undefined
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch(): void
}

const noShownPage = () => undefined

type FeedData<T> = InfiniteData<Page<T>, PagePosition>

/**
 * Perf: a poll reads the first page alone and puts it in place of the feed's first one; the infinite query's own
 * refetch would read every page loaded so far on each tick.
 */
function useFeedPolling<T>(
  feedKey: QueryKey,
  interval: number | false,
  enabled: boolean,
  read: (signal: AbortSignal) => Promise<Page<T>>,
) {
  const client = useQueryClient()
  const pollKey = [...feedKey, "poll"]
  const shown = () => client.getQueryData<FeedData<T>>(feedKey)?.pages[0]
  useQuery<Page<T>>({
    queryKey: pollKey,
    queryFn: (context) => {
      const first = shown()
      // Perf: the first run takes the page the feed just read, so the first read waits a whole interval.
      if (client.getQueryData(pollKey) === undefined && first !== undefined) return first
      return politeRead(
        context,
        async () => {
          const page = await read(context.signal)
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
}

/**
 * Reads by cursor when the service does, by page number otherwise, each row once. The session's organization and
 * user are part of its query key.
 */
export function useResourceFeed<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: UseResourceFeedOptions<F> = {},
): ResourceFeedState<T, S> {
  const layer = useDataLayer()
  const { session, errors } = layer
  const policy = refreshPolicy(resource, options.refresh)
  const cursor = resource.service.capabilities.position === PagePositionKind.cursor
  const size = options.size ?? 25
  const base: Omit<Query<F>, "position"> = {
    filter: resource.filterOf(options.filter ?? {}),
    search: options.search === undefined || options.search === "" ? undefined : options.search,
    sort: options.sort ?? resource.defaultSort,
    size,
  }
  const queryKey = resourceFeedKey(resource, sessionScope(session), base)
  const enabled = options.enabled !== false
  const readPage = (position: PagePosition, signal: AbortSignal) =>
    errors.run((call) => listPage(resource, { ...base, position }, call), {
      operation: Operation.query,
      signal,
      session,
    })
  const result = useInfiniteQuery<Page<T>, Error, InfiniteData<Page<T>, PagePosition>, typeof queryKey, PagePosition>({
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: (context) => politeRead(context, () => readPage(context.pageParam, context.signal), noShownPage),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled,
    ...refreshOptions(policy),
    refetchInterval: false,
    meta: feedMeta,
  })
  useFeedPolling(queryKey, policy.interval, enabled && result.isSuccess, (signal) =>
    readPage(firstPosition(cursor), signal),
  )
  const pages = result.data?.pages
  const rows = useMemo(() => {
    const seen = new Set<string>()
    return (pages ?? []).flatMap((page) =>
      page.items.filter((row) => {
        const key = resource.idKey(resource.idOf(row))
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }),
    )
  }, [pages, resource])
  const { fetchNextPage, refetch, hasNextPage, isFetchingNextPage } = result
  return {
    rows,
    summary: isSummarized(resource, pages?.[0]) ? pages[0].summary : undefined,
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
    },
    isLoading: options.enabled !== false && result.isPending,
    isFetching: result.isFetching,
    isLoadingMore: isFetchingNextPage,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
  }
}
