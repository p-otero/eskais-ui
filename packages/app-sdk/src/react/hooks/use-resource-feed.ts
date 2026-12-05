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
import { politeRead } from "../polling.ts"
import { refreshOptions } from "./use-resource.ts"

const feedMeta = { serverData: "feed" }

export type ResourceFeedOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** Default 25. */
  size?: number
  enabled?: boolean
  refresh?: RefreshPolicy
}

export type ResourceFeedState<T> = {
  /** Every page read so far, each row once. */
  rows: T[]
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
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

const noShownPage = () => undefined

/**
 * Reads by cursor when the service does, by page number otherwise, each row once. The session's organization and
 * user are part of its query key.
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
    queryFn: (context) =>
      politeRead(
        context,
        () =>
          errors.run((call) => resource.service.list({ ...base, position: context.pageParam }, call), {
            operation: Operation.query,
            signal: context.signal,
            session,
          }),
        noShownPage,
      ),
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
