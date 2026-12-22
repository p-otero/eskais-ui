import {
  hashKey,
  notifyManager,
  QueryObserver,
  type DefaultedQueryObserverOptions,
  type QueryClient,
  type QueryKey,
  type QueryObserverResult,
} from "@tanstack/query-core"

import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { Operation } from "../core/constants.ts"
import type { SortSpec } from "../core/contracts.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { warnInDevelopment } from "../navigation/shortcuts.ts"
import { listAll, listAllLimit, type ListAll, type ListAllOptions } from "../resource/list-all.ts"
import type { Option, Resource } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"

const noRows: readonly never[] = []

type OptionsLayer = { errors: Errors; session: Session | undefined }

/**
 * The query `useResourceOptions` caches a resource's rows under, for `useQueries` or a server prefetch: blocks that
 * read several resources whole share its cache entries.
 */
export function resourceOptionsQuery<T, Id, F>(
  resource: Resource<T, Id, F>,
  read: ListAllOptions<F>,
  layer: OptionsLayer,
) {
  const limit = read.limit ?? listAllLimit
  const { search } = read
  const filter = resource.filterOf({ ...read.filter })
  const sort = read.sort ?? resource.defaultSort
  return {
    queryKey: [...resource.queryKey, "all", filter, search, sort, limit, sessionScope(layer.session)],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ListAll<T>> => {
      const all = await layer.errors.run((context) => listAll(resource, context, { ...read, filter, sort, limit }), {
        operation: Operation.query,
        signal,
        session: layer.session,
      })
      if (all.truncated)
        warnInDevelopment(
          `useResourceOptions(${resource.key}) stopped at ${String(limit)} rows; narrow its filter or raise \`limit\`.`,
        )
      return all
    },
    retry: false,
    staleTime: resource.staleTime,
  }
}

export type ResourceOptionsSnapshot<T> = {
  options: readonly Option[]
  rows: readonly T[]
  /** More rows matched than `limit`: the options aren't all of them. */
  truncated: boolean
  isLoading: boolean
  error: ServiceError | undefined
}

export type ResourceOptionsControllerActions = {
  refetch: () => void
}

export type ResourceOptionsControllerOptions<T, F> = {
  client: QueryClient
  filter?: Partial<F> | undefined
  /** Default the resource's `title`. */
  label?: ((row: T) => string) | undefined
  /** Default the row's id, as text. */
  value?: ((row: T) => string) | undefined
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[] | undefined
  /** The most rows it reads; past it, `truncated` is true and development builds warn. Default `listAllLimit`. */
  limit?: number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ResourceOptionsController<T> = Controller<ResourceOptionsSnapshot<T>, ResourceOptionsControllerActions> &
  ResourceOptionsControllerActions & {
    readonly resourceKey: string
  }

export type ResourceOptionsBindingInputs<T, Id, F> = {
  resource: Resource<T, Id, F>
  filter: Partial<F> | undefined
  label: ((row: T) => string) | undefined
  value: ((row: T) => string) | undefined
  sort: readonly SortSpec[] | undefined
  limit: number | undefined
  enabled: boolean
  session: Session | undefined
  errors: Errors
}

export type ResourceOptionsBinding<T, Id, F> = {
  controller: ResourceOptionsController<T>
  snapshotFor: (inputs: ResourceOptionsBindingInputs<T, Id, F>) => ResourceOptionsSnapshot<T>
  sync: (inputs: ResourceOptionsBindingInputs<T, Id, F>) => void
}

type BuiltOptions<T> = {
  queryHash: string
  options: DefaultedQueryObserverOptions<ListAll<T>, Error, ListAll<T>, ListAll<T>, QueryKey>
}

function makeOptionsConfig<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  filter: Partial<F> | undefined,
  sort: readonly SortSpec[] | undefined,
  limit: number | undefined,
  enabled: boolean,
  session: Session | undefined,
  errors: Errors,
): BuiltOptions<T> {
  const query = resourceOptionsQuery(
    resource,
    {
      ...(filter === undefined ? {} : { filter }),
      ...(sort === undefined ? {} : { sort }),
      ...(limit === undefined ? {} : { limit }),
    },
    { session, errors },
  )
  const defaulted = client.defaultQueryOptions<ListAll<T>, Error, ListAll<T>, ListAll<T>, QueryKey>({
    ...query,
    enabled,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(query.queryKey), options: defaulted }
}

function sameSnapshot<T>(a: ResourceOptionsSnapshot<T>, b: ResourceOptionsSnapshot<T>): boolean {
  return (
    Object.is(a.options, b.options) &&
    Object.is(a.rows, b.rows) &&
    a.truncated === b.truncated &&
    a.isLoading === b.isLoading &&
    Object.is(a.error, b.error)
  )
}

export function createResourceOptionsBinding<T, Id, F>(
  initialResource: Resource<T, Id, F>,
  options: ResourceOptionsControllerOptions<T, F>,
): ResourceOptionsBinding<T, Id, F> {
  const { client } = options
  let resource = initialResource
  let filter = options.filter
  let labelFn = options.label
  let valueFn = options.value
  let sort = options.sort
  let limit = options.limit
  let enabled = options.enabled !== false
  let session = options.session
  let errors = options.errors ?? defineErrors()

  let current = makeOptionsConfig(client, resource, filter, sort, limit, enabled, session, errors)
  const observer = new QueryObserver<ListAll<T>, Error, ListAll<T>, ListAll<T>, QueryKey>(client, current.options)

  let ctrlCtx: ControllerContext | undefined
  let lastRawError: unknown = null
  let lastMappedError: ServiceError | undefined
  function mapError(raw: unknown): ServiceError | undefined {
    if (raw === null || raw === undefined) {
      lastRawError = null
      lastMappedError = undefined
      return undefined
    }
    if (raw === lastRawError) return lastMappedError
    lastRawError = raw
    lastMappedError = toServiceError(raw)
    return lastMappedError
  }

  let cachedRows: readonly T[] | undefined
  let cachedResource: Resource<T, Id, F> | undefined
  let cachedLabel: ((row: T) => string) | undefined
  let cachedValue: ((row: T) => string) | undefined
  let cachedOptions: readonly Option[] = []
  function optionsOf(
    targetResource: Resource<T, Id, F>,
    rows: readonly T[],
    targetLabel: ((row: T) => string) | undefined,
    targetValue: ((row: T) => string) | undefined,
  ): readonly Option[] {
    if (
      rows === cachedRows &&
      targetResource === cachedResource &&
      targetLabel === cachedLabel &&
      targetValue === cachedValue
    ) {
      return cachedOptions
    }
    cachedRows = rows
    cachedResource = targetResource
    cachedLabel = targetLabel
    cachedValue = targetValue
    cachedOptions = rows.map((row) => ({
      value: targetValue ? targetValue(row) : targetResource.idKey(targetResource.idOf(row)),
      label: targetLabel ? targetLabel(row) : targetResource.title(row),
    }))
    return cachedOptions
  }

  function buildSnapshot(
    targetResource: Resource<T, Id, F>,
    targetEnabled: boolean,
    targetLabel: ((row: T) => string) | undefined,
    targetValue: ((row: T) => string) | undefined,
    result: QueryObserverResult<ListAll<T>, Error>,
  ): ResourceOptionsSnapshot<T> {
    const rows = result.data?.rows ?? noRows
    return {
      options: optionsOf(targetResource, rows, targetLabel, targetValue),
      rows,
      truncated: result.data?.truncated ?? false,
      isLoading: result.isPending && targetEnabled,
      error: mapError(result.error),
    }
  }

  const base = defineController<ResourceOptionsSnapshot<T>, ResourceOptionsControllerActions>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)

      ctx.isBusy(
        () => observer.getCurrentResult().isFetching,
        () => observer.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stop = observer.subscribe(batched)
        observer.updateResult()
        return stop
      })

      ctx.onReset(() => {
        observer.setOptions(current.options)
      })

      const refetch = (): void => {
        if (!ctx.isDisposed()) void ctx.track(observer.refetch())
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(resource, enabled, labelFn, valueFn, result)
        },
        readServer: () =>
          buildSnapshot(resource, enabled, labelFn, valueFn, observer.getOptimisticResult(current.options)),
        actions: { refetch },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "options",
      resource: initialResource.key,
    },
  )

  function sync(inputs: ResourceOptionsBindingInputs<T, Id, F>): void {
    const next = makeOptionsConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.sort,
      inputs.limit,
      inputs.enabled,
      inputs.session,
      inputs.errors,
    )
    const unchanged =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.label === labelFn &&
      inputs.value === valueFn &&
      next.queryHash === current.queryHash
    if (unchanged) return

    resource = inputs.resource
    filter = inputs.filter
    labelFn = inputs.label
    valueFn = inputs.value
    sort = inputs.sort
    limit = inputs.limit
    enabled = inputs.enabled
    session = inputs.session
    errors = inputs.errors
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ResourceOptionsBindingInputs<T, Id, F>): ResourceOptionsSnapshot<T> {
    const next = makeOptionsConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.sort,
      inputs.limit,
      inputs.enabled,
      inputs.session,
      inputs.errors,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.label === labelFn &&
      inputs.value === valueFn &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(
      inputs.resource,
      inputs.enabled,
      inputs.label,
      inputs.value,
      observer.getOptimisticResult(next.options),
    )
  }

  const controller: ResourceOptionsController<T> = {
    ...base,
    refetch: base.actions.refetch,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a resource's full `{ value, label }` option list built on `defineController`: shares
 * `resourceOptionsQuery` cache keys, tracks truncation, `refetch()`, `settled()` and `reset()`, with no React
 * dependency. `useResourceOptions` is a thin React binding over the same controller.
 */
export function createResourceOptions<T, Id, F>(
  resource: Resource<T, Id, F>,
  options: ResourceOptionsControllerOptions<T, F>,
): ResourceOptionsController<T> {
  return createResourceOptionsBinding(resource, options).controller
}
