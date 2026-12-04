"use client"

import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query"
import { useMemo } from "react"

import { CursorDirection, Operation, PagePositionKind } from "../../core/constants.ts"
import type { Page, PagePosition, Query, SortSpec } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { refreshPolicy } from "../../resource/resource.ts"
import type { RefreshPolicy, Resource } from "../../resource/resource-types.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { resourceFeedKey } from "../keys.ts"
import { refreshOptions } from "./use-resource.ts"

const feedMeta = { serverData: "feed" }

export type ResourceFeedOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** The resource's `defaultSort` by default. */
  sort?: readonly SortSpec[]
  /** Rows per page; 25 by default. */
  size?: number
  enabled?: boolean
  /** This feed's own refresh policy, over the resource's. */
  refresh?: RefreshPolicy
}

export type ResourceFeedState<T> = {
  /** Every page read so far, in order, each row once. */
  rows: T[]
  /** Whether another page follows. */
  hasMore: boolean
  /** Reads the next page; nothing while one is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  /** Reads the feed again from its first page. */
  refetch(): void
}

const firstPosition = (cursor: boolean): PagePosition =>
  cursor ? { cursor: null, direction: CursorDirection.forward } : { page: 1 }

function nextPosition<T>(page: Page<T>, pages: readonly Page<T>[], size: number, cursor: boolean) {
  if (cursor) {
    if (page.nextCursor === undefined || page.nextCursor === null || page.hasMore === false) return undefined
    return { cursor: page.nextCursor, direction: CursorDirection.forward }
  }
  const read = pages.reduce((sum, entry) => sum + entry.items.length, 0)
  const more = page.hasMore ?? (page.total === undefined ? page.items.length >= size : read < page.total)
  return more ? { page: pages.length + 1 } : undefined
}

/**
 * A resource as an endless list, for feeds and narrow screens: pages by cursor when the service reads by cursor, by
 * number otherwise, each row once. The session's organization and user are part of its query key, so switching user
 * never shows the previous user's rows.
 */
export function useResourceFeed<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ResourceFeedOptions<F> = {},
): ResourceFeedState<T> {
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
  const result = useInfiniteQuery<Page<T>, Error, InfiniteData<Page<T>, PagePosition>, typeof queryKey, PagePosition>({
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: ({ pageParam, signal }) =>
      errors.run((context) => resource.service.list({ ...base, position: pageParam }, context), {
        operation: Operation.query,
        signal,
        session,
      }),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled: options.enabled !== false,
    ...refreshOptions(policy),
    meta: feedMeta,
  })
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
