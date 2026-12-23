"use client"

import type { QueryClient, QueryKey } from "@tanstack/react-query"

import { pausedRead, ServerQueryKind } from "@/components/ui/server-data-cache"
import {
  Navigation,
  resolveNavigation,
  type NavigationMode,
  type PageRequest,
  type PageResult,
  type PageSource,
  type SortSpec,
  SourcePosition,
} from "@/lib/page-source"

const pageMeta = { serverData: ServerQueryKind.page }
const infiniteMeta = { serverData: ServerQueryKind.infinite }

type InfiniteRequest<F> = { filter: F; sort: readonly SortSpec[]; size: number }

type PageParam = number | string | null

function pageKey<F>(source: PageSource<unknown, F>, request: PageRequest<F>): QueryKey {
  return [...source.key, "page", request.filter, request.sort, request.position, request.size]
}

/** One page of a source, as `useServerPage` asks for it. */
function pageQuery<T, F>(client: QueryClient, source: PageSource<T, F>, request: PageRequest<F>) {
  return {
    queryKey: pageKey(source, request),
    queryFn: (context: { queryKey: QueryKey; signal: AbortSignal }) =>
      pausedRead(client, context, () => source.fetchPage(request, { signal: context.signal })),
    meta: pageMeta,
  }
}

/** Pages that add up, as `useServerInfinite` asks for them. */
function infiniteQuery<T, F>(client: QueryClient, source: PageSource<T, F>, request: InfiniteRequest<F>) {
  const cursorMode = source.capabilities.position === SourcePosition.cursor
  const queryKey: QueryKey = [...source.key, "infinite", request.filter, request.sort, request.size]
  const initialPageParam: PageParam = cursorMode ? null : 1
  return {
    queryKey,
    queryFn: (context: { queryKey: QueryKey; signal: AbortSignal; pageParam: PageParam }) =>
      pausedRead(client, context, () =>
        source.fetchPage(
          {
            ...request,
            position: cursorMode
              ? { cursor: typeof context.pageParam === "number" ? null : context.pageParam, direction: "forward" }
              : { page: typeof context.pageParam === "number" ? context.pageParam : 1 },
          },
          { signal: context.signal },
        ),
      ),
    initialPageParam,
    getNextPageParam: (last: PageResult<T>, all: PageResult<T>[]): PageParam | undefined => {
      if (cursorMode) return last.nextCursor ?? undefined
      const total = last.total ?? last.totalEstimate
      const more =
        last.hasMore ?? (total === undefined ? last.items.length >= request.size : all.length * request.size < total)
      return more && last.items.length > 0 ? all.length + 1 : undefined
    },
    meta: infiniteMeta,
  }
}

const isAsked = (client: QueryClient, queryKey: QueryKey) =>
  typeof window === "undefined" || client.getQueryState(queryKey) !== undefined

const quietly = () => {}

/** Asks for one thing in a first render, once, beside the module that draws it: the hook that reads it finds the answer. */
function startRead(
  client: QueryClient,
  query: { queryKey: QueryKey; queryFn: (context: { signal: AbortSignal }) => Promise<unknown>; staleTime: number },
) {
  if (!isAsked(client, query.queryKey)) client.query({ ...query, retry: false }).catch(quietly)
}

/** Whether a table's pages add up, by a button or as it scrolls, rather than take each other's place. */
function addsUp(source: PageSource<unknown, never>, mode?: NavigationMode) {
  const navigation = resolveNavigation(source.capabilities, mode)
  return navigation === Navigation.loadMore || navigation === Navigation.infinite
}

/**
 * Asks for a table's first rows in its first render, once, beside the parts it declares and not after them. The table's
 * own query takes the answer from the cache.
 */
function startRows<T, F>(
  client: QueryClient,
  source: PageSource<T, F>,
  request: PageRequest<F>,
  navigation?: NavigationMode,
) {
  if (addsUp(source, navigation)) {
    const { filter, sort, size } = request
    const query = infiniteQuery(client, source, { filter, sort, size })
    if (!isAsked(client, query.queryKey)) client.infiniteQuery(query).catch(quietly)
    return
  }
  const query = pageQuery(client, source, request)
  if (!isAsked(client, query.queryKey)) client.query(query).catch(quietly)
}

export { addsUp, infiniteQuery, pageKey, pageQuery, startRead, startRows }
export type { InfiniteRequest, PageParam }
