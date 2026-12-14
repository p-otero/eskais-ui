"use client"

import { hashKey, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useMemo, useState, useSyncExternalStore } from "react"

import { assumeType } from "../../core/assume.ts"
import { Operation, ResourceAction, ServiceErrorKind, TargetKind, TotalKind } from "../../core/constants.ts"
import { EditConflict, isEditConflictError } from "../../concurrency/concurrency.ts"
import type { CallContext, Page, Query, Target, Version } from "../../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRecord } from "../../core/guards.ts"
import { checkWrite, resourceWriter, type WriteOptions } from "../../resource/resource-writer.ts"

export type { WriteOptions }
import type { Errors } from "../../errors/define-errors.ts"
import { dependentsOf, refreshPolicy, type RefreshPolicy, type Resource } from "../../resource/resource.ts"
import type { ResolvedRefresh, ResourceInputs } from "../../resource/resource-types.ts"
import { isSummarized, listPage, type ResourceSummarized } from "../../resource/resource-summary.ts"
import { includeOf, resolveRelations, withoutStaleRelations } from "../../resource/relations.ts"
import { parentFilter } from "../../resource/scope.ts"
import { sessionScope, type SessionScope } from "../../session/scope.ts"
import type { View, ViewState } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"
import { keptData } from "../kept-data.ts"
import {
  inSessionScope,
  isStaleScope,
  resourceDetailKey,
  resourceDetailWithKey,
  resourcePageKey,
  resourceRecordKey,
} from "../keys.ts"
import { heldRead, markOwnChange } from "../new-rows.ts"
import { cachedRows, changeCachedRows, restoreCache } from "../optimistic.ts"
import { relationContext } from "../relation-context.ts"
import { politeInterval, politeRead } from "../polling.ts"
import { useNewRows } from "./use-new-rows.ts"
import { useNewRowsCount } from "./use-new-rows-count.ts"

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

export type ResourceListState<T, F, S = undefined> = {
  rows: T[]
  total: TotalInfo
  /** What the answer says over every row that matches, from the page the rows are of; typed by the resource's `summary.schema`. */
  summary: S | undefined
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch(): void
  /**
   * Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`, and the rows
   * `refresh.newRowsCount` counts.
   */
  newRows: number
  /** The rows already shown keep their place. */
  showNewRows(): void
}

export type UseResourceListOptions<T, F, Id> = {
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

export function useResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: UseResourceListOptions<T, F, Id> = {},
): ResourceListState<T, F, S> {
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
          read(layer, context.signal, (call) => listPage(resource, query, call)),
        ),
      ),
    retry: false,
    enabled: options.enabled !== false,
    ...refreshOptions(policy),
    placeholderData: keptData(resource.queryKey, [scope]),
    meta: pageMeta,
  })
  const held = useNewRows(queryKey)
  const counted = useNewRowsCount(resource, queryKey, {
    source: policy.newRowsCount,
    filter: query.filter,
    search: query.search,
    interval: policy.interval,
  })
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
    summary: isSummarized(resource, result.data) ? result.data.summary : undefined,
    state,
    setState,
    isLoading: result.isPending,
    isFetching: result.isFetching,
    error: toError(result.error),
    refetch: () => void refetch(),
    newRows: held.count + counted.count,
    showNewRows: () => {
      if (counted.count > 0) counted.show()
      else held.apply()
    },
  }
}

export type ResourceState<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch(): void
}

export type UseResourceOptions = {
  paths?: readonly string[]
  /**
   * When the record reloads: on focus and on reconnect as the resource's `refresh` by default, and every `interval` ms
   * while the page is visible only when it's given here.
   */
  refresh?: Pick<RefreshPolicy, "onFocus" | "onReconnect" | "interval" | "staleTime">
}

/**
 * With `paths`, the related records come with it, one request per relation through the cache, and the plain record
 * stays cached on its own.
 */
export function useResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: UseResourceOptions = {},
): ResourceState<T> {
  const layer = useDataLayer()
  const { session } = layer
  const client = useQueryClient()
  const policy = { ...refreshPolicy(resource, options.refresh), interval: options.refresh?.interval ?? false }
  const key = id === undefined ? "" : resource.idKey(id)
  const scope = sessionScope(session)
  const include = includeOf(resource.relations, options.paths ?? [])
  // Spec: the plain record's read is shared by every caller of this id, so it runs on its own query's signal.
  const readPlain = (staleTime: number) =>
    client.fetchQuery<T>({
      queryKey: resourceDetailKey(resource, key, scope),
      queryFn: ({ signal }) => {
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        return read(layer, signal, (context) => resource.service.get(id, context))
      },
      retry: false,
      staleTime,
    })
  const queryKey = resourceDetailWithKey(resource, key, include, scope)
  const result = useQuery<T>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, async () => {
        const { signal } = context
        if (id === undefined) return Promise.reject(new TypeError("No id."))
        if (include.length === 0) return read(layer, signal, (call) => resource.service.get(id, call))
        const reloads = client.getQueryData(queryKey) !== undefined
        const plain = await readPlain(reloads ? 0 : policy.staleTime)
        const [row] = await resolveRelations(resource, [plain], options.paths ?? [], {
          ...relationContext(client, session),
          signal,
          session,
        })
        if (row === undefined) throw new TypeError("No record.")
        return row
      }),
    enabled: id !== undefined,
    ...refreshOptions(policy),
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

/**
 * Also refreshes the resources that show its records through a relation. `except` are reads left as they are: the
 * copies a write has just put there.
 */
export function invalidateResource(
  client: QueryClient,
  resource: { key?: string; queryKey: readonly unknown[] },
  { except = [] }: { except?: readonly QueryKey[] } = {},
) {
  const kept = new Set(except.map((queryKey) => hashKey(queryKey)))
  const others = kept.size === 0 ? {} : { predicate: (query: { queryHash: string }) => !kept.has(query.queryHash) }
  const dependents = resource.key === undefined ? [] : dependentsOf({ key: resource.key })
  for (const changed of [resource.key, ...dependents.map((entry) => entry.resource.key)])
    if (changed !== undefined) markOwnChange(client, changed)
  return Promise.all([
    client.invalidateQueries({ queryKey: resource.queryKey, ...others }),
    ...dependents.map((entry) => client.invalidateQueries({ queryKey: entry.resource.queryKey })),
  ]).then(() => undefined)
}

/**
 * By default it's this browser's change, so the next reloads show every row; `{ own: false }` leaves held lists
 * holding. The cached copies are updated; with the session's `scope`, the record is cached in it too.
 */
export function writeRow<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  row: T,
  {
    own = true,
    scope,
    from = scope,
  }: {
    own?: boolean
    /** Also caches the row as this scope's copy of its record. */
    scope?: SessionScope | undefined
    /** The scope the row was read in (`scope` by default): dropped once the `DataLayer` reads in another. */
    from?: SessionScope | undefined
  } = {},
) {
  if (from !== undefined && isStaleScope(client, from)) return
  const id = resource.idKey(resource.idOf(row))
  if (own) markOwnChange(client, resource.key)
  const merged = (old: unknown) =>
    isRecord(old) && isRecord(row) ? withoutStaleRelations(resource.relations, old, { ...old, ...row }) : row
  if (scope !== undefined) client.setQueryData(resourceDetailKey(resource, id, scope), row)
  const plain = resourceDetailKey(resource, id).length
  for (const [queryKey, old] of client.getQueriesData<unknown>({ queryKey: resourceRecordKey(resource, id) }))
    if (old !== undefined) client.setQueryData(queryKey, queryKey.length === plain ? row : merged(old))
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
  const { session, errors, audit, labels } = useDataLayer()
  const client = useQueryClient()
  return useMemo(() => {
    const scope = sessionScope(session)
    const conflictOf = async (
      raw: unknown,
      id: Id,
      options: WriteOptions & { version?: Version | undefined },
      base: T | undefined,
      mine: Partial<T>,
    ) => {
      const error = errors.classify(raw)
      if (!isEditConflictError(error, options.version !== undefined)) return raw
      const current = isServerRow<T>(error.current)
        ? error.current
        : await errors.run((context) => resource.service.get(id, context), {
            operation: Operation.query,
            session: options.session ?? session,
          })
      return new EditConflict<T>(error, { current, base, mine })
    }
    const write = resourceWriter(resource, { session, errors, audit, labels })
    const rowsOf = (ids: readonly Id[]) =>
      cachedRows(
        client,
        resource,
        ids.map((id) => resource.idKey(id)),
        (key) => inSessionScope(key, scope),
      )
    const idsOf = (target: Target<Id, F>): readonly Id[] => (target.kind === TargetKind.ids ? target.ids : [])
    return {
      async create(input, options = {}) {
        const body = resource.inputOf(resource.parent ? { ...parentFilter(resource), ...input } : input)
        const row = await write(ResourceAction.create, options, (context) => resource.service.create(body, context), {
          ids: [],
          input: body,
        })
        void invalidateResource(client, resource)
        return row
      },
      async update(id, given, options = {}) {
        const patch = resource.inputOf(given)
        const key = resource.idKey(id)
        const base = options.base ?? client.getQueryData<T>(resourceDetailKey(resource, key, scope))
        const rows = base === undefined ? rowsOf([id]) : [base]
        const { optimistic = false } = options
        const as = { session: options.session ?? session, notAllowed: labels.notAllowed }
        const allowed = checkWrite(resource, ResourceAction.update, rows, as) === true
        const show = optimistic === true ? (row: T): T => Object.assign({}, row, patch) : optimistic
        const snapshot = show === false || !allowed ? undefined : await changeCachedRows(client, resource, [key], show)
        try {
          const row = await write(
            ResourceAction.update,
            options,
            (context) => resource.service.update(id, patch, { ...context, version: options.version }),
            { ids: [id], input: patch, rows },
          )
          writeRow(client, resource, row, { scope })
          void invalidateResource(client, resource)
          return row
        } catch (error) {
          restoreCache(client, snapshot)
          throw await conflictOf(error, id, options, base, patch)
        }
      },
      async remove(target, options = {}) {
        try {
          await write(
            ResourceAction.remove,
            options,
            (context) => resource.service.remove(target, { ...context, version: options.version }),
            { ids: idsOf(target), rows: rowsOf(idsOf(target)) },
          )
        } catch (error) {
          const [only] = target.kind === TargetKind.ids ? target.ids : []
          if (only === undefined) throw error
          const base = client.getQueryData<T>(resourceDetailKey(resource, resource.idKey(only), scope))
          throw await conflictOf(error, only, options, base, {})
        } finally {
          // Spec: a delete of several ids that fails may still have removed some of them.
          void invalidateResource(client, resource)
        }
      },
      async restore(target, options = {}) {
        const restore = resource.service.restore
        if (!restore) throw new ServiceFailure(serviceError(ServiceErrorKind.forbidden, labels.refusals.noSoftDelete))
        await write(ResourceAction.restore, options, (context) => restore.call(resource.service, target, context), {
          ids: idsOf(target),
          rows: rowsOf(idsOf(target)),
        })
        void invalidateResource(client, resource)
      },
    }
  }, [client, resource, session, errors, audit, labels])
}
