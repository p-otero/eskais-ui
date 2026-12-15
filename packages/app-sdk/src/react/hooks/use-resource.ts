"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { Operation, ResourceAction, ServiceErrorKind, TargetKind } from "../../core/constants.ts"
import { EditConflict, isEditConflictError } from "../../concurrency/concurrency.ts"
import type { CallContext, Target, Version } from "../../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../../core/errors.ts"
import { checkWrite, resourceWriter, type WriteOptions } from "../../resource/resource-writer.ts"

export type { WriteOptions }
import type { Errors } from "../../errors/define-errors.ts"
import { refreshPolicy, type RefreshPolicy, type Resource } from "../../resource/resource.ts"
import type { ResourceInputs } from "../../resource/resource-types.ts"
import type { ResourceSummarized } from "../../resource/resource-summary.ts"
import { includeOf, resolveRelations } from "../../resource/relations.ts"
import { parentFilter } from "../../resource/scope.ts"
import { sessionScope } from "../../session/scope.ts"
import type { View, ViewState } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"
import { inSessionScope, resourceDetailKey, resourceDetailWithKey } from "../keys.ts"
import { createResourceListBinding, type ResourceListBindingInputs, type TotalInfo } from "../list-controller.ts"
import { cachedRows, changeCachedRows, restoreCache } from "../optimistic.ts"
import { relationContext } from "../relation-context.ts"
import { politeRead, refreshOptions } from "../polling.ts"
import { invalidateResource, writeRow } from "../resource-cache.ts"

export { refreshOptions, type TotalInfo }

const resourceMeta = { serverData: "resource" }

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

export function useResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: UseResourceListOptions<T, F, Id> = {},
): ResourceListState<T, F, S> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createResourceListBinding(resource, {
      client,
      session: layer.session,
      errors: layer.errors,
      view: options.view,
      filter: options.filter,
      enabled,
      refresh: options.refresh,
      autoStart: false,
    }),
  )
  const inputs: ResourceListBindingInputs<T, Id, F, S> = {
    resource,
    session: layer.session,
    errors: layer.errors,
    view: options.view,
    filter: options.filter,
    enabled,
    refresh: options.refresh,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      session: layer.session,
      errors: layer.errors,
      view: options.view,
      filter: options.filter,
      enabled,
      refresh: options.refresh,
    })
  }, [binding, resource, layer.session, layer.errors, options.view, options.filter, enabled, options.refresh])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    setState: binding.controller.setState,
    refetch: binding.controller.refetch,
    showNewRows: binding.controller.showNewRows,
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
