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
import type { CountContext } from "../core/contracts.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { isRecord, isString } from "../core/guards.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { refreshPolicy, type RefreshPolicy, type Resource } from "../resource/resource.ts"
import { searchKey } from "../resource/query-keys.ts"
import type { ResolvedRefresh } from "../resource/resource-types.ts"
import { parentFilter } from "../resource/scope.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { resourceCountKey, resourceSourceKey } from "./keys.ts"
import { politeRead, refreshOptions } from "./polling.ts"

export type ResourceCountRead<F> = {
  key: string
  count: (filter: F, context: CountContext) => Promise<number>
}

export type ResourceCountSnapshot = {
  count: number | undefined
  error: ServiceError | undefined
  isFetching: boolean
}

export type ResourceCountControllerActions = {
  refetch: () => void
}

export type ResourceCountControllerOptions<F = Record<string, unknown>> = {
  client: QueryClient
  /**
   * `interval` polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last
   * count. No polling by default.
   */
  refresh?: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  /** Polls while the page is hidden too. Default false. */
  refetchIntervalInBackground?: boolean | undefined
  enabled?: boolean | undefined
  /** Counts what a list searching for it shows; a `q` in `filter` is the search too. */
  search?: string | undefined
  /**
   * A count of its own, kept apart from the table's total: a "new since" endpoint the list's filter never carries.
   * `key` names it in the cache.
   */
  read?: ResourceCountRead<F> | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ResourceCountController = Controller<ResourceCountSnapshot, ResourceCountControllerActions> &
  ResourceCountControllerActions & {
    readonly resourceKey: string
  }

export type ResourceCountBindingInputs<T, Id, F> = {
  resource: Resource<T, Id, F>
  filter: Partial<F>
  refresh: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  refetchIntervalInBackground: boolean
  enabled: boolean
  search: string | undefined
  read: ResourceCountRead<F> | undefined
  session: Session | undefined
  errors: Errors
}

export type ResourceCountBinding<T, Id, F> = {
  controller: ResourceCountController
  snapshotFor: (inputs: ResourceCountBindingInputs<T, Id, F>) => ResourceCountSnapshot
  sync: (inputs: ResourceCountBindingInputs<T, Id, F>) => void
}

type BuiltCount = {
  queryHash: string
  options: DefaultedQueryObserverOptions<number, Error, number, number, QueryKey>
}

function searchOf(filter: object, search: string | undefined) {
  const { [searchKey]: inFilter, ...rest } = isRecord(filter) ? filter : {}
  const given = search ?? (isString(inFilter) ? inFilter : undefined)
  return { rest, search: given === "" ? undefined : given }
}

function resolveCountPolicy<T, Id, F>(
  resource: Resource<T, Id, F>,
  refresh: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined,
): ResolvedRefresh {
  return { ...refreshPolicy(resource, refresh), interval: refresh?.interval ?? false }
}

function samePolicy(a: ResolvedRefresh, b: ResolvedRefresh): boolean {
  return (
    a.onFocus === b.onFocus &&
    a.onReconnect === b.onReconnect &&
    a.interval === b.interval &&
    a.staleTime === b.staleTime
  )
}

function makeCountConfig<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  searchInput: string | undefined,
  own: ResourceCountRead<F> | undefined,
  enabled: boolean,
  refetchIntervalInBackground: boolean,
  policy: ResolvedRefresh,
  session: Session | undefined,
  errors: Errors,
): BuiltCount {
  const scope = sessionScope(session)
  const { rest, search } = searchOf(filter, searchInput)
  const full = resource.filterOf(rest)
  const shown = search === undefined ? rest : { ...rest, [searchKey]: search }
  const queryKey: QueryKey = own
    ? [...resourceCountKey(resource, shown, scope), own.key]
    : resource.service.count
      ? [...resourceSourceKey(resource, parentFilter(resource), [], scope), "total", shown]
      : resourceCountKey(resource, shown, scope)
  const defaulted = client.defaultQueryOptions<number, Error, number, number, QueryKey>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, () =>
        errors.run(
          async (call) => {
            if (own) return own.count(full, { ...call, search })
            if (resource.service.count) return resource.service.count(full, { ...call, search })
            const page = await resource.service.list(
              { filter: full, search, sort: [], size: 1, position: { page: 1 } },
              call,
            )
            return page.total ?? page.items.length
          },
          { operation: Operation.query, signal: context.signal, session },
        ),
      ),
    retry: false,
    enabled,
    refetchIntervalInBackground,
    ...refreshOptions(policy),
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(queryKey), options: defaulted }
}

function sameSnapshot(a: ResourceCountSnapshot, b: ResourceCountSnapshot): boolean {
  return a.count === b.count && Object.is(a.error, b.error) && a.isFetching === b.isFetching
}

export function createResourceCountBinding<T, Id, F>(
  initialResource: Resource<T, Id, F>,
  initialFilter: Partial<F>,
  options: ResourceCountControllerOptions<F>,
): ResourceCountBinding<T, Id, F> {
  const { client } = options
  let resource = initialResource
  let filter = initialFilter
  let policy = resolveCountPolicy(resource, options.refresh)
  let refetchIntervalInBackground = options.refetchIntervalInBackground === true
  let enabled = options.enabled !== false
  let search = options.search
  let own = options.read
  let session = options.session
  let errors = options.errors ?? defineErrors()

  let current = makeCountConfig(
    client,
    resource,
    filter,
    search,
    own,
    enabled,
    refetchIntervalInBackground,
    policy,
    session,
    errors,
  )
  const observer = new QueryObserver<number, Error, number, number, QueryKey>(client, current.options)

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

  function buildSnapshot(result: QueryObserverResult<number, Error>): ResourceCountSnapshot {
    return {
      count: result.data,
      error: mapError(result.error),
      isFetching: result.isFetching,
    }
  }

  const base = defineController<ResourceCountSnapshot, ResourceCountControllerActions>(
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
          return buildSnapshot(result)
        },
        readServer: () => buildSnapshot(observer.getOptimisticResult(current.options)),
        actions: { refetch },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "count",
      resource: initialResource.key,
    },
  )

  function sync(inputs: ResourceCountBindingInputs<T, Id, F>): void {
    const nextPolicy = resolveCountPolicy(inputs.resource, inputs.refresh)
    const next = makeCountConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.search,
      inputs.read,
      inputs.enabled,
      inputs.refetchIntervalInBackground,
      nextPolicy,
      inputs.session,
      inputs.errors,
    )
    const unchanged =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.refetchIntervalInBackground === refetchIntervalInBackground &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.read === own &&
      samePolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (unchanged) return

    resource = inputs.resource
    filter = inputs.filter
    policy = nextPolicy
    refetchIntervalInBackground = inputs.refetchIntervalInBackground
    enabled = inputs.enabled
    search = inputs.search
    own = inputs.read
    session = inputs.session
    errors = inputs.errors
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ResourceCountBindingInputs<T, Id, F>): ResourceCountSnapshot {
    const nextPolicy = resolveCountPolicy(inputs.resource, inputs.refresh)
    const next = makeCountConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.search,
      inputs.read,
      inputs.enabled,
      inputs.refetchIntervalInBackground,
      nextPolicy,
      inputs.session,
      inputs.errors,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.refetchIntervalInBackground === refetchIntervalInBackground &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.read === own &&
      samePolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(observer.getOptimisticResult(next.options))
  }

  const controller: ResourceCountController = {
    ...base,
    refetch: base.actions.refetch,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a filtered resource count built on `defineController`: shares totals with `ResourceTable`
 * when the service exposes `count`, supports rate-limited polling, `refetch()`, `settled()` and `reset()`, with no
 * React dependency. `useResourceCount` is a thin React binding over the same controller.
 */
export function createResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options: ResourceCountControllerOptions<F>,
): ResourceCountController {
  return createResourceCountBinding(resource, filter, options).controller
}
