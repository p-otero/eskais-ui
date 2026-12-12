"use client"

import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query"
import { useMemo } from "react"

import { CursorDirection, ResourceAction } from "../../core/constants.ts"
import type { Page, PagePosition } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import type { Allowed } from "../../core/refusal.ts"
import { historyEntries, readHistory, type HistoryEntry, type Revision } from "../../history/history.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { resourceHistoryKey } from "../keys.ts"

export type UseResourceHistoryOptions<T> = {
  /** The record, for permission rules that read it. */
  row?: T | undefined
  /** Revisions per read. Default 20. */
  size?: number
  enabled?: boolean
}

export type ResourceHistoryState<T> = {
  /** Newest first, each with its changes. */
  entries: HistoryEntry<T>[]
  /** `check(ResourceAction.history, row)`, its reason in the `DataLayer`'s locale; nothing is read while refused. */
  allowed: Allowed
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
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

/**
 * A record's revisions, newest first, read page by page from `audit.history` once the session may see them. Changes
 * come from the backend, or from two consecutive snapshots.
 */
export function useResourceHistory<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  options: UseResourceHistoryOptions<T> = {},
): ResourceHistoryState<T> {
  const { session, errors, labels } = useDataLayer()
  const size = options.size ?? 20
  const cursor = resource.audit?.history?.cursor === true
  const allowed = resource.check(ResourceAction.history, options.row, {
    session,
    notAllowed: labels.history.notAllowed,
  })
  const enabled = options.enabled !== false && allowed === true
  const result = useInfiniteQuery<
    Page<Revision<T>>,
    Error,
    InfiniteData<Page<Revision<T>>, PagePosition>,
    readonly unknown[],
    PagePosition
  >({
    queryKey: resourceHistoryKey(resource, resource.idKey(id), sessionScope(session), size),
    initialPageParam: firstPosition(cursor),
    queryFn: (context) =>
      readHistory(
        resource,
        id,
        { size, position: context.pageParam },
        { session, errors, signal: context.signal, row: options.row },
      ),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled,
    staleTime: resource.staleTime,
  })
  const pages = result.data?.pages
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = result
  const entries = useMemo(
    () =>
      historyEntries(
        resource,
        (pages ?? []).flatMap((page) => page.items),
        { complete: !hasNextPage, session },
      ),
    [pages, resource, hasNextPage, session],
  )
  return {
    entries,
    allowed,
    hasMore: hasNextPage,
    loadMore: () => {
      if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
    },
    isLoading: enabled && result.isPending,
    isLoadingMore: isFetchingNextPage,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
  }
}
