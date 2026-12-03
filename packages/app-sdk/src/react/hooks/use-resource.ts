"use client"

import { keepPreviousData, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore } from "react"

import { ResourceAction, ServiceErrorKind, TotalKind } from "../../core/constants.ts"
import type { Page, Query, Target, Version } from "../../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRecord } from "../../core/guards.ts"
import { dependentsOf, searchKey, type Resource } from "../../resource/resource.ts"
import { includeOf, resolveRelations } from "../../resource/relations.ts"
import { warnInDevelopment } from "../../navigation/shortcuts.ts"
import type { View, ViewState } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"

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
  filter?: Partial<F>
  enabled?: boolean
}

const emptyFilter = {}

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
    const filter = resource.filterOf({ ...base, ...fixed })
    return {
      filter,
      search: state.search === "" ? undefined : state.search,
      sort: state.sort,
      size: state.size,
      position: { page: state.page },
    }
  }, [resource, view, state, fixed])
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

/**
 * One record. With `paths` (the fields a record's page shows), its relations come with it: the related records are
 * read in one request per relation, through the cache, and the plain record stays cached on its own.
 */
export function useResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: { paths?: readonly string[] } = {},
): ResourceState<T> {
  const { session } = useDataLayer()
  const client = useQueryClient()
  const key = id === undefined ? "" : resource.idKey(id)
  const include = includeOf(resource.relations, options.paths ?? [])
  const readPlain = (signal: AbortSignal) =>
    client.fetchQuery<T>({
      queryKey: resourceDetailKey(resource, key),
      queryFn: () => {
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        return resource.service.get(id, { signal, session })
      },
      staleTime: resource.staleTime,
    })
  const result = useQuery<T>({
    queryKey:
      include.length === 0 ? resourceDetailKey(resource, key) : [...resourceDetailKey(resource, key), "with", include],
    queryFn: async ({ signal }) => {
      if (id === undefined) return Promise.reject(new TypeError("No id."))
      if (include.length === 0) return resource.service.get(id, { signal, session })
      const [row] = await resolveRelations(resource, [await readPlain(signal)], options.paths ?? [], {
        signal,
        session,
        known: (target, related) => client.getQueryData(resourceDetailKey(target, related)),
        seed: (target, record) =>
          client.setQueryData(resourceDetailKey(target, target.idKey(target.idOf(record))), record),
        warn: warnInDevelopment,
        canRead: (target) => target.check(ResourceAction.get, undefined, session) === true,
      })
      if (row === undefined) throw new TypeError("No record.")
      return row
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

/**
 * Refreshes every query of a resource and of the resources that show its records through a relation (orders show
 * their customer, so a customer's change refreshes the orders lists too).
 */
export function invalidateResource(client: QueryClient, resource: { key?: string; queryKey: readonly unknown[] }) {
  const dependents = resource.key === undefined ? [] : dependentsOf({ key: resource.key })
  return Promise.all([
    client.invalidateQueries({ queryKey: resource.queryKey }),
    ...dependents.map((entry) => client.invalidateQueries({ queryKey: entry.resource.queryKey })),
  ]).then(() => undefined)
}

export function writeRow<T, Id, F>(client: QueryClient, resource: Resource<T, Id, F>, row: T) {
  const id = resource.idKey(resource.idOf(row))
  client.setQueryData(resourceDetailKey(resource, id), row)
  client.setQueriesData<Page<T>>({ queryKey: [...resource.queryKey, "page"] }, (page) =>
    page && isRecord(page)
      ? { ...page, items: page.items.map((item) => (resource.idKey(resource.idOf(item)) === id ? row : item)) }
      : page,
  )
  for (const { resource: dependent, relation } of dependentsOf(resource)) {
    client.setQueriesData<Page<unknown>>({ queryKey: dependent.queryKey }, (page) => {
      if (!page || !isRecord(page) || !Array.isArray(page.items)) return page
      return { ...page, items: page.items.map((item) => withRelated(item, relation, id, row)) }
    })
  }
}

function withRelated(item: unknown, relation: string, id: string, row: unknown): unknown {
  if (!isRecord(item)) return item
  const shown = item[relation]
  const sameId = (entry: unknown) => isRecord(entry) && String(entry.id) === id
  if (Array.isArray(shown)) {
    const list: readonly unknown[] = shown
    return list.some(sameId) ? { ...item, [relation]: list.map((entry) => (sameId(entry) ? row : entry)) } : item
  }
  return sameId(shown) ? { ...item, [relation]: row } : item
}

export type ResourceMutations<T, Id, F> = {
  create(input: Partial<T>): Promise<T>
  update(id: Id, patch: Partial<T>, options?: { version?: Version | undefined }): Promise<T>
  remove(target: Target<Id, F>): Promise<void>
  restore(target: Target<Id, F>): Promise<void>
}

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

export function useResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options: { refetchInterval?: number | undefined } = {},
): { count: number | undefined; error: ServiceError | undefined } {
  const { session } = useDataLayer()
  const result = useQuery<number>({
    queryKey: resourceCountKey(resource, filter),
    queryFn: async ({ signal }) => {
      const full = resource.filterOf(filter)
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
