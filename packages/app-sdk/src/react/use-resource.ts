"use client"

import { keepPreviousData, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore } from "react"

import { assumeType } from "../assume.ts"
import { ServiceErrorKind, TotalKind } from "../constants.ts"
import type { Page, Query, Target, Version } from "../contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../errors.ts"
import { isRecord } from "../guards.ts"
import { searchKey, type Resource } from "../resource.ts"
import type { View, ViewState } from "../view.ts"
import { useDataLayer } from "./data-layer.tsx"

const pageMeta = { serverData: "page" }
const resourceMeta = { serverData: "resource" }

export type TotalInfo =
  | { kind: typeof TotalKind.exact; value: number }
  | { kind: typeof TotalKind.estimate; value: number }
  | { kind: typeof TotalKind.none }

/** The key `server-data` gives a page, so a `ServerDataTable` over `resource.source` shares the cached page. */
export function resourcePageKey<F>(resource: { queryKey: readonly unknown[] }, query: Query<F>): QueryKey {
  const filter = { ...query.filter, ...(query.search === undefined ? {} : { [searchKey]: query.search }) }
  return [...resource.queryKey, "page", filter, query.sort, query.position, query.size]
}

export function resourceDetailKey(resource: { queryKey: readonly unknown[] }, id: string): QueryKey {
  return [...resource.queryKey, "detail", id]
}

export function resourceCountKey(resource: { queryKey: readonly unknown[] }, filter: unknown): QueryKey {
  return [...resource.queryKey, "count", filter]
}

function totalOf(page: Page<unknown> | undefined): TotalInfo {
  if (page?.total !== undefined) return { kind: TotalKind.exact, value: page.total }
  if (page?.totalEstimate !== undefined) return { kind: TotalKind.estimate, value: page.totalEstimate }
  return { kind: TotalKind.none }
}

const toError = (error: unknown): ServiceError | undefined =>
  error === null || error === undefined ? undefined : toServiceError(error)

export type ResourceListState<T, F> = {
  rows: T[]
  total: TotalInfo
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch(): void
}

export type ResourceListOptions<T, F, Id> = {
  view?: View<T, F, Id>
  /** A fixed filter, like a master-detail's. */
  filter?: Partial<F>
  enabled?: boolean
}

const emptyFilter = {}

/** One page of a resource, following a view's state or its own. */
export function useResourceList<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ResourceListOptions<T, F, Id> = {},
): ResourceListState<T, F> {
  const { session } = useDataLayer()
  const [own, setOwn] = useState<ViewState<F>>(() => ({
    filter: {},
    search: "",
    sort: resource.defaultSort,
    page: 1,
    size: 25,
  }))
  const view = options.view
  const subscribe = useCallback((listener: () => void) => view?.subscribe(listener) ?? (() => {}), [view])
  const viewed = useSyncExternalStore(
    subscribe,
    () => view?.getState(),
    () => view?.getState(),
  )
  const state = viewed ?? own
  const fixed = options.filter ?? emptyFilter
  const query: Query<F> = useMemo(() => {
    const base = view ? view.filter() : state.filter
    // Workaround: the view's filter and the fixed one are both `Partial<F>`; the service reads them as its `F`.
    const filter = assumeType<F>({ ...base, ...fixed })
    return {
      filter,
      search: state.search === "" ? undefined : state.search,
      sort: state.sort,
      size: state.size,
      position: { page: state.page },
    }
  }, [view, state, fixed])
  const result = useQuery<Page<T>>({
    queryKey: resourcePageKey(resource, query),
    queryFn: ({ signal }) => resource.service.list(query, { signal, session }),
    enabled: options.enabled !== false,
    staleTime: resource.staleTime,
    placeholderData: keepPreviousData,
    meta: pageMeta,
  })
  const setState = useCallback(
    (patch: Partial<ViewState<F>>) => {
      if (view) view.setState(patch)
      else setOwn((previous) => ({ ...previous, ...patch }))
    },
    [view],
  )
  const { refetch } = result
  return {
    rows: result.data?.items ?? [],
    total: totalOf(result.data),
    state,
    setState,
    isLoading: result.isPending,
    isFetching: result.isFetching,
    error: toError(result.error),
    refetch: () => void refetch(),
  }
}

export type ResourceState<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch(): void
}

/** One record by id; the version it was read at, for a later update. */
export function useResource<T, Id, F>(resource: Resource<T, Id, F>, id: Id | undefined): ResourceState<T> {
  const { session } = useDataLayer()
  const key = id === undefined ? "" : resource.idKey(id)
  const result = useQuery<T>({
    queryKey: resourceDetailKey(resource, key),
    queryFn: ({ signal }) => {
      if (id === undefined) return Promise.reject(new TypeError("No id."))
      return resource.service.get(id, { signal, session })
    },
    enabled: id !== undefined,
    staleTime: resource.staleTime,
    retry: (failures, error) => toServiceError(error).retryable && failures < 2,
    meta: resourceMeta,
  })
  const row = result.data
  const { refetch } = result
  return {
    row,
    version: row === undefined ? undefined : resource.service.versionOf?.(row),
    isLoading: id !== undefined && result.isPending,
    error: toError(result.error),
    refetch: () => void refetch(),
  }
}

/** Refreshes every cached read of a resource: lists, records, counts and `Server…` components over its source. */
export function invalidateResource(client: QueryClient, resource: { queryKey: readonly unknown[] }) {
  return client.invalidateQueries({ queryKey: resource.queryKey })
}

/** Writes a saved row into every cached page and its record, so lists show it before they reload. */
export function writeRow<T, Id, F>(client: QueryClient, resource: Resource<T, Id, F>, row: T) {
  const id = resource.idKey(resource.idOf(row))
  client.setQueryData(resourceDetailKey(resource, id), row)
  client.setQueriesData<Page<T>>({ queryKey: [...resource.queryKey, "page"] }, (page) =>
    page && isRecord(page)
      ? { ...page, items: page.items.map((item) => (resource.idKey(resource.idOf(item)) === id ? row : item)) }
      : page,
  )
}

export type ResourceMutations<T, Id, F> = {
  create(input: Partial<T>): Promise<T>
  update(id: Id, patch: Partial<T>, options?: { version?: Version | undefined }): Promise<T>
  remove(target: Target<Id, F>): Promise<void>
  restore(target: Target<Id, F>): Promise<void>
}

/** Create, update, remove and restore, each refreshing every list, record and count of the resource after. */
export function useResourceMutations<T, Id, F>(resource: Resource<T, Id, F>): ResourceMutations<T, Id, F> {
  const { session } = useDataLayer()
  const client = useQueryClient()
  return useMemo(() => {
    const context = () => ({ signal: new AbortController().signal, session })
    return {
      async create(input) {
        const row = await resource.service.create(input, context())
        void invalidateResource(client, resource)
        return row
      },
      async update(id, patch, options = {}) {
        const row = await resource.service.update(id, patch, { ...context(), version: options.version })
        writeRow(client, resource, row)
        void invalidateResource(client, resource)
        return row
      },
      async remove(target) {
        await resource.service.remove(target, context())
        void invalidateResource(client, resource)
      },
      async restore(target) {
        const restore = resource.service.restore
        if (!restore)
          throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "This resource has no restore."))
        await restore.call(resource.service, target, context())
        void invalidateResource(client, resource)
      },
    }
  }, [client, resource, session])
}

/** How many rows match a filter: the service's `count`, or a one-row page's total. Refreshes with the resource. */
export function useResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options: { refetchInterval?: number | undefined } = {},
): { count: number | undefined; error: ServiceError | undefined } {
  const { session } = useDataLayer()
  const result = useQuery<number>({
    queryKey: resourceCountKey(resource, filter),
    queryFn: async ({ signal }) => {
      // Workaround: a count's filter is a `Partial<F>`, which the service reads as its `F`.
      const full = assumeType<F>(filter)
      if (resource.service.count) return resource.service.count(full, { signal, session })
      const page = await resource.service.list(
        { filter: full, sort: [], size: 1, position: { page: 1 } },
        { signal, session },
      )
      return page.total ?? page.items.length
    },
    staleTime: resource.staleTime,
    ...(options.refetchInterval === undefined ? {} : { refetchInterval: options.refetchInterval }),
  })
  return { count: result.data, error: toError(result.error) }
}
