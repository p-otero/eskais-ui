"use client"

import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore } from "react"

import { assumeType } from "../../core/assume.ts"
import {
  Idempotency,
  Operation,
  ResourceAction,
  ServiceErrorKind,
  TargetKind,
  TotalKind,
} from "../../core/constants.ts"
import { EditConflict, isEditConflictError } from "../../concurrency/concurrency.ts"
import type { CallContext, Page, Query, Target, Version } from "../../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRecord } from "../../core/guards.ts"
import type { Errors } from "../../errors/define-errors.ts"
import { dependentsOf, refreshPolicy, type RefreshPolicy, type Resource } from "../../resource/resource.ts"
import type { ResolvedRefresh, ResourceInputs } from "../../resource/resource-types.ts"
import { includeOf, resolveRelations } from "../../resource/relations.ts"
import { parentFilter } from "../../resource/scope.ts"
import { warnInDevelopment } from "../../navigation/shortcuts.ts"
import { sessionScope, type SessionScope } from "../../session/scope.ts"
import type { View, ViewState } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"
import {
  resourceCountKey,
  resourceDetailKey,
  resourceDetailWithKey,
  resourcePageKey,
  resourceSourceKey,
} from "../keys.ts"
import { heldRead, markOwnChange } from "../new-rows.ts"
import { changeCachedRows, restoreCache } from "../optimistic.ts"
import { politeInterval, politeRead } from "../polling.ts"
import { useNewRows } from "./use-new-rows.ts"

const pageMeta = { serverData: "page" }
const resourceMeta = { serverData: "resource" }

export type TotalInfo =
  | { kind: typeof TotalKind.exact; value: number }
  | { kind: typeof TotalKind.estimate; value: number }
  | { kind: typeof TotalKind.none }

function totalOf(page: Page<unknown> | undefined): TotalInfo {
  if (page?.total !== undefined) return { kind: TotalKind.exact, value: page.total }
  if (page?.totalEstimate !== undefined) return { kind: TotalKind.estimate, value: page.totalEstimate }
  return { kind: TotalKind.none }
}

const toError = (error: unknown): ServiceError | undefined =>
  error === null || error === undefined ? undefined : toServiceError(error)

type Layer = { errors: Errors; session: CallContext["session"] }

function read<Value>(layer: Layer, signal: AbortSignal, call: (context: CallContext) => Promise<Value>) {
  return layer.errors.run(call, { operation: Operation.query, signal, session: layer.session })
}

export type ResourceListState<T, F> = {
  rows: T[]
  total: TotalInfo
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch(): void
  /** Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`. */
  newRows: number
  /** The rows already shown keep their place. */
  showNewRows(): void
}

export type ResourceListOptions<T, F, Id> = {
  view?: View<T, F, Id>
  filter?: Partial<F>
  enabled?: boolean
  refresh?: RefreshPolicy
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

const emptyFilter = {}

const sameScope = (key: unknown, scope: SessionScope) =>
  Array.isArray(key) && key.length === scope.length && key.every((part, index) => part === scope[index])

export function useResourceList<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ResourceListOptions<T, F, Id> = {},
): ResourceListState<T, F> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const policy = refreshPolicy(resource, options.refresh)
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
  const scope = sessionScope(layer.session)
  const queryKey = [...resourcePageKey(resource, query), scope]
  const result = useQuery<Page<T>>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, () =>
        heldRead(client, resource, queryKey, policy.newRows, () =>
          read(layer, context.signal, (call) => resource.service.list(query, call)),
        ),
      ),
    retry: false,
    enabled: options.enabled !== false,
    ...refreshOptions(policy),
    placeholderData: (previous, previousQuery) =>
      previousQuery !== undefined && sameScope(previousQuery.queryKey.at(-1), scope)
        ? keepPreviousData(previous)
        : undefined,
    meta: pageMeta,
  })
  const held = useNewRows(queryKey)
  const setState = useCallback(
    (patch: Partial<ViewState<F>>) => {
      if (view) view.setState(patch)
      else setOwn((previous) => ({ ...previous, ...patch }))
    },
    [view, setOwn],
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
    newRows: held.count,
    showNewRows: held.apply,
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
 * With `paths`, the related records come with it, one request per relation through the cache, and the plain record
 * stays cached on its own.
 */
export function useResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: { paths?: readonly string[] } = {},
): ResourceState<T> {
  const layer = useDataLayer()
  const { session } = layer
  const client = useQueryClient()
  const { onFocus, onReconnect } = resource.refresh
  const key = id === undefined ? "" : resource.idKey(id)
  const include = includeOf(resource.relations, options.paths ?? [])
  const readPlain = (signal: AbortSignal) =>
    client.fetchQuery<T>({
      queryKey: resourceDetailKey(resource, key),
      queryFn: () => {
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        return read(layer, signal, (context) => resource.service.get(id, context))
      },
      retry: false,
      staleTime: resource.staleTime,
    })
  const result = useQuery<T>({
    queryKey: resourceDetailWithKey(resource, key, include),
    queryFn: async ({ signal }) => {
      if (id === undefined) return Promise.reject(new TypeError("No id."))
      if (include.length === 0) return read(layer, signal, (context) => resource.service.get(id, context))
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
    refetchOnWindowFocus: onFocus,
    refetchOnReconnect: onReconnect,
    retry: false,
    meta: resourceMeta,
  })
  const row = result.data
  const { refetch } = result
  return {
    row,
    version: row === undefined ? undefined : resource.versionOf(row),
    isLoading: id !== undefined && result.isPending,
    error: toError(result.error),
    refetch: () => void refetch(),
  }
}

/** Also refreshes the resources that show its records through a relation. */
export function invalidateResource(client: QueryClient, resource: { key?: string; queryKey: readonly unknown[] }) {
  const dependents = resource.key === undefined ? [] : dependentsOf({ key: resource.key })
  for (const changed of [resource.key, ...dependents.map((entry) => entry.resource.key)])
    if (changed !== undefined) markOwnChange(client, changed)
  return Promise.all([
    client.invalidateQueries({ queryKey: resource.queryKey }),
    ...dependents.map((entry) => client.invalidateQueries({ queryKey: entry.resource.queryKey })),
  ]).then(() => undefined)
}

/**
 * By default it's this browser's change, so the next reloads show every row; `{ own: false }` leaves held lists
 * holding.
 */
export function writeRow<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  row: T,
  { own = true }: { own?: boolean } = {},
) {
  const id = resource.idKey(resource.idOf(row))
  if (own) markOwnChange(client, resource.key)
  const merged = (old: unknown) => (isRecord(old) && isRecord(row) ? { ...old, ...row } : row)
  client.setQueryData(resourceDetailKey(resource, id), row)
  client.setQueriesData<unknown>({ queryKey: [...resourceDetailKey(resource, id), "with"] }, merged)
  client.setQueriesData<unknown>({ queryKey: resource.queryKey }, (data: unknown) => {
    if (!isRecord(data) || !Array.isArray(data.items)) return data
    const items: readonly unknown[] = data.items
    return {
      ...data,
      // Workaround: a cached page of this resource holds its rows; `idOf` reads the id the same way from any of them.
      items: items.map((item) =>
        isRecord(item) && resource.idKey(resource.idOf(assumeType<T>(item))) === id ? merged(item) : item,
      ),
    }
  })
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

export type WriteOptions = { signal?: AbortSignal | undefined; idempotencyKey?: string | undefined }

export type UpdateOptions<T> = WriteOptions & {
  /** A newer version on the server is an `EditConflict`. */
  version?: Version | undefined
  /** The conflict's `base`; default the cached record. */
  base?: T | undefined
  /** Shows the change in every cached copy at once and puts it back on failure: `true` merges the patch. */
  optimistic?: boolean | ((row: T) => T)
}

/**
 * An expired session signs in again and the write runs once more; a network error retries only for a write the
 * resource declares `idempotency` for. A versioned write that finds a newer record rejects with an `EditConflict`.
 */
export type ResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>> = {
  /** `Create` is the resource's create body (its service's): an order with its lines. */
  create(input: Create, options?: WriteOptions): Promise<T>
  update(id: Id, patch: Update, options?: UpdateOptions<T>): Promise<T>
  remove(target: Target<Id, F>, options?: WriteOptions & { version?: Version | undefined }): Promise<void>
  restore(target: Target<Id, F>, options?: WriteOptions): Promise<void>
}

function isServerRow<T>(value: unknown): value is T {
  return value !== undefined
}

export function useResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>>(
  resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
): ResourceMutations<T, Id, F, Create, Update> {
  const { session, errors } = useDataLayer()
  const client = useQueryClient()
  return useMemo(() => {
    const conflictOf = async (raw: unknown, versioned: boolean, id: Id, base: T | undefined, mine: Partial<T>) => {
      const error = errors.classify(raw)
      if (!isEditConflictError(error, versioned)) return raw
      const current = isServerRow<T>(error.current)
        ? error.current
        : await errors.run((context) => resource.service.get(id, context), { operation: Operation.query, session })
      return new EditConflict<T>(error, { current, base, mine })
    }
    const write = <Value>(
      action: ResourceAction,
      options: WriteOptions,
      call: (context: CallContext) => Promise<Value>,
    ): Promise<Value> =>
      errors.run(call, {
        operation: Operation.mutation,
        session,
        signal: options.signal,
        idempotency: resource.options.idempotency?.[action] ?? Idempotency.none,
        idempotencyKey: options.idempotencyKey,
      })
    return {
      async create(input, options = {}) {
        const body = resource.inputOf(resource.parent ? { ...parentFilter(resource), ...input } : input)
        const row = await write(ResourceAction.create, options, (context) => resource.service.create(body, context))
        void invalidateResource(client, resource)
        return row
      },
      async update(id, given, options = {}) {
        const patch = resource.inputOf(given)
        const key = resource.idKey(id)
        const base = options.base ?? client.getQueryData<T>(resourceDetailKey(resource, key))
        const { optimistic = false } = options
        const show = optimistic === true ? (row: T): T => Object.assign({}, row, patch) : optimistic
        const snapshot = show === false ? [] : await changeCachedRows(client, resource, [key], show)
        try {
          const row = await write(ResourceAction.update, options, (context) =>
            resource.service.update(id, patch, { ...context, version: options.version }),
          )
          writeRow(client, resource, row)
          void invalidateResource(client, resource)
          return row
        } catch (error) {
          restoreCache(client, snapshot)
          throw await conflictOf(error, options.version !== undefined, id, base, patch)
        }
      },
      async remove(target, options = {}) {
        try {
          await write(ResourceAction.remove, options, (context) =>
            resource.service.remove(target, { ...context, version: options.version }),
          )
        } catch (error) {
          const [only] = target.kind === TargetKind.ids ? target.ids : []
          if (only === undefined) throw error
          const base = client.getQueryData<T>(resourceDetailKey(resource, resource.idKey(only)))
          throw await conflictOf(error, options.version !== undefined, only, base, {})
        }
        void invalidateResource(client, resource)
      },
      async restore(target, options = {}) {
        const restore = resource.service.restore
        if (!restore)
          throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "This resource has no restore."))
        await write(ResourceAction.restore, options, (context) => restore.call(resource.service, target, context))
        void invalidateResource(client, resource)
      },
    }
  }, [client, resource, session, errors])
}

export type ResourceCountOptions<F = Record<string, unknown>> = {
  /** Polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last count. */
  refetchInterval?: number | undefined
  /** Polls while the page is hidden too. Default false. */
  refetchIntervalInBackground?: boolean | undefined
  enabled?: boolean | undefined
  /**
   * A count of its own, kept apart from the table's total: a "new since" endpoint the list's filter never carries.
   * `key` names it in the cache.
   */
  read?: { key: string; count: (filter: F, context: CallContext) => Promise<number> } | undefined
}

/**
 * How many records match `filter`: the service's `count`, else one row of `list` and its `total`. With the service's
 * `count` it shares the request of a `ResourceTable` showing the same filter, whose total it is. Polled with
 * `refetchInterval`, it backs a "3 new tickets" notice: a rate-limited poll keeps the last count and waits as long as
 * the server says before it asks again; a `read` of its own keeps that count apart from the table's total.
 */
export function useResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options: ResourceCountOptions<F> = {},
): { count: number | undefined; error: ServiceError | undefined; isFetching: boolean; refetch(): void } {
  const layer = useDataLayer()
  const own = options.read
  const queryKey = own
    ? [...resourceCountKey(resource, resource.filterOf(filter)), own.key]
    : resource.service.count
      ? [...resourceSourceKey(resource, parentFilter(resource)), "total", filter]
      : resourceCountKey(resource, resource.filterOf(filter))
  const result = useQuery<number>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, () =>
        read(layer, context.signal, async (call) => {
          const full = resource.filterOf(filter)
          if (own) return own.count(full, call)
          if (resource.service.count) return resource.service.count(full, call)
          const page = await resource.service.list({ filter: full, sort: [], size: 1, position: { page: 1 } }, call)
          return page.total ?? page.items.length
        }),
      ),
    retry: false,
    staleTime: resource.staleTime,
    enabled: options.enabled !== false,
    refetchIntervalInBackground: options.refetchIntervalInBackground === true,
    ...(options.refetchInterval === undefined ? {} : { refetchInterval: politeInterval(options.refetchInterval) }),
  })
  const { refetch } = result
  return {
    count: result.data,
    error: toError(result.error),
    isFetching: result.isFetching,
    refetch: () => void refetch(),
  }
}
