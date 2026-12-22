import {
  hashKey,
  InfiniteQueryObserver,
  notifyManager,
  type DefaultedInfiniteQueryObserverOptions,
  type InfiniteData,
  type InfiniteQueryObserverOptions,
  type InfiniteQueryObserverResult,
  type QueryClient,
  type QueryKey,
} from "@tanstack/query-core"

import {
  defineController,
  type Controller,
  type ControllerContext,
  type ControllerScope,
} from "../controller/controller.ts"
import { ResourceAction } from "../core/constants.ts"
import type { Page, PagePosition } from "../core/contracts.ts"
import type { HistoryLabels } from "../core/history-labels.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { firstPosition, nextPosition } from "../core/feed-position.ts"
import { type Decision, isAllowed } from "../core/decision.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { historyEntries, readHistory, type HistoryEntry, type Revision } from "../history/history.ts"
import { appLocale } from "../i18n/app-locale.ts"
import { historyLabelsOf } from "../i18n/history-messages.ts"
import type { Resource } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { resourceHistoryKey } from "./keys.ts"

type HistoryPages<T> = InfiniteData<Page<Revision<T>>, PagePosition>

export type ResourceHistorySnapshot<T> = {
  /** Newest first, each with its changes. */
  entries: HistoryEntry<T>[]
  /** `check(ResourceAction.history, row)`, its reason in the controller's locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
}

export type ResourceHistoryControllerActions = {
  /** Does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
}

export type ResourceHistoryControllerOptions<T> = {
  client: QueryClient
  /** The record, for permission rules that read it. */
  row?: T | undefined
  /** Revisions per read. Default 20. */
  size?: number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  labels?: HistoryLabels | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ResourceHistoryController<T> = Controller<ResourceHistorySnapshot<T>, ResourceHistoryControllerActions> &
  ResourceHistoryControllerActions & {
    readonly resourceKey: string
  }

export type ResourceHistoryBindingInputs<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  row: T | undefined
  size: number | undefined
  enabled: boolean
  session: Session | undefined
  errors: Errors
  labels: HistoryLabels
}

export type ResourceHistoryBinding<T, Id, F> = {
  controller: ResourceHistoryController<T>
  snapshotFor: (inputs: ResourceHistoryBindingInputs<T, Id, F>) => ResourceHistorySnapshot<T>
  sync: (inputs: ResourceHistoryBindingInputs<T, Id, F>) => void
}

type BuiltHistory<T> = {
  queryHash: string
  decision: Decision
  queryEnabled: boolean
  options: DefaultedInfiniteQueryObserverOptions<Page<Revision<T>>, Error, HistoryPages<T>, QueryKey, PagePosition>
}

function makeHistoryConfig<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  id: Id,
  row: T | undefined,
  size: number,
  enabled: boolean,
  session: Session | undefined,
  errors: Errors,
  labels: HistoryLabels,
): BuiltHistory<T> {
  const cursor = resource.audit?.history?.cursor === true
  const allowed = resource.check(ResourceAction.history, row, {
    session,
    notAllowed: labels.notAllowed,
  })
  const queryEnabled = enabled && isAllowed(allowed)
  const queryKey: QueryKey = resourceHistoryKey(resource, resource.idKey(id), sessionScope(session), size)
  const infiniteOptions: InfiniteQueryObserverOptions<
    Page<Revision<T>>,
    Error,
    HistoryPages<T>,
    QueryKey,
    PagePosition
  > = {
    queryKey,
    initialPageParam: firstPosition(cursor),
    queryFn: (context) =>
      readHistory(
        resource,
        id,
        { size, position: context.pageParam },
        { session, errors, signal: context.signal, row },
      ),
    getNextPageParam: (page, pages) => nextPosition(page, pages, size, cursor),
    retry: false,
    enabled: queryEnabled,
    staleTime: resource.staleTime,
  }
  const baseDefaults = client.defaultQueryOptions<Page<Revision<T>>, Error, HistoryPages<T>, HistoryPages<T>, QueryKey>(
    {
      queryKey,
      retry: false,
      enabled: queryEnabled,
      staleTime: resource.staleTime,
    },
  )
  const defaulted: DefaultedInfiniteQueryObserverOptions<
    Page<Revision<T>>,
    Error,
    HistoryPages<T>,
    QueryKey,
    PagePosition
  > = {
    ...infiniteOptions,
    queryHash: baseDefaults.queryHash,
    refetchOnReconnect: baseDefaults.refetchOnReconnect,
    throwOnError: baseDefaults.throwOnError,
    _optimisticResults: "optimistic",
  }
  return { queryHash: hashKey(queryKey), decision: allowed, queryEnabled, options: defaulted }
}

function sameSnapshot<T>(a: ResourceHistorySnapshot<T>, b: ResourceHistorySnapshot<T>): boolean {
  const sameAllowed =
    isAllowed(a.decision) || isAllowed(b.decision) ? a.decision === b.decision : a.decision.reason === b.decision.reason
  return (
    Object.is(a.entries, b.entries) &&
    sameAllowed &&
    a.hasMore === b.hasMore &&
    a.isLoading === b.isLoading &&
    a.isLoadingMore === b.isLoadingMore &&
    Object.is(a.error, b.error)
  )
}

export function createResourceHistoryBinding<T, Id, F>(
  initialResource: Resource<T, Id, F>,
  initialId: Id,
  options: ResourceHistoryControllerOptions<T>,
): ResourceHistoryBinding<T, Id, F> {
  const { client } = options
  let resource = initialResource
  let id = initialId
  let row = options.row
  let size = options.size ?? 20
  let enabled = options.enabled !== false
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let labels = options.labels ?? historyLabelsOf(appLocale.get())

  let current = makeHistoryConfig(client, resource, id, row, size, enabled, session, errors, labels)
  const observer = new InfiniteQueryObserver<Page<Revision<T>>, Error, HistoryPages<T>, QueryKey, PagePosition>(
    client,
    current.options,
  )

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

  let cachedPages: readonly Page<Revision<T>>[] | undefined
  let cachedResource: Resource<T, Id, F> | undefined
  let cachedComplete: boolean | undefined
  let cachedSession: Session | undefined
  let cachedEntries: HistoryEntry<T>[] = []
  function entriesOf(
    targetResource: Resource<T, Id, F>,
    pages: readonly Page<Revision<T>>[] | undefined,
    complete: boolean,
    targetSession: Session | undefined,
  ): HistoryEntry<T>[] {
    if (
      pages === cachedPages &&
      targetResource === cachedResource &&
      complete === cachedComplete &&
      targetSession === cachedSession
    ) {
      return cachedEntries
    }
    cachedPages = pages
    cachedResource = targetResource
    cachedComplete = complete
    cachedSession = targetSession
    cachedEntries = historyEntries(
      targetResource,
      (pages ?? []).flatMap((page) => page.items),
      { complete, session: targetSession },
    )
    return cachedEntries
  }

  function buildSnapshot(
    targetResource: Resource<T, Id, F>,
    allowed: Decision,
    queryEnabled: boolean,
    targetSession: Session | undefined,
    result: InfiniteQueryObserverResult<HistoryPages<T>, Error>,
  ): ResourceHistorySnapshot<T> {
    return {
      entries: entriesOf(targetResource, result.data?.pages, !result.hasNextPage, targetSession),
      decision: allowed,
      hasMore: result.hasNextPage,
      isLoading: queryEnabled && result.isPending,
      isLoadingMore: result.isFetchingNextPage,
      error: mapError(result.error),
    }
  }

  const base = defineController<ResourceHistorySnapshot<T>, ResourceHistoryControllerActions>(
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

      const loadMore = (): void => {
        if (ctx.isDisposed()) return
        const result = observer.getCurrentResult()
        if (result.hasNextPage && !result.isFetchingNextPage) void ctx.track(observer.fetchNextPage())
      }

      const refetch = (): void => {
        if (!ctx.isDisposed()) void ctx.track(observer.refetch())
      }

      return {
        read: () => {
          const result = ctx.isActive() ? observer.getCurrentResult() : observer.getOptimisticResult(current.options)
          return buildSnapshot(resource, current.decision, current.queryEnabled, session, result)
        },
        readServer: () =>
          buildSnapshot(
            resource,
            current.decision,
            current.queryEnabled,
            session,
            observer.getOptimisticResult(current.options),
          ),
        actions: { loadMore, refetch },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "history",
      resource: initialResource.key,
    },
  )

  function sync(inputs: ResourceHistoryBindingInputs<T, Id, F>): void {
    const nextSize = inputs.size ?? 20
    const next = makeHistoryConfig(
      client,
      inputs.resource,
      inputs.id,
      inputs.row,
      nextSize,
      inputs.enabled,
      inputs.session,
      inputs.errors,
      inputs.labels,
    )
    const unchanged =
      inputs.resource === resource &&
      Object.is(inputs.id, id) &&
      Object.is(inputs.row, row) &&
      nextSize === size &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.labels === labels &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (unchanged) return

    resource = inputs.resource
    id = inputs.id
    row = inputs.row
    size = nextSize
    enabled = inputs.enabled
    session = inputs.session
    errors = inputs.errors
    labels = inputs.labels
    current = next
    observer.setOptions(next.options)
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ResourceHistoryBindingInputs<T, Id, F>): ResourceHistorySnapshot<T> {
    const nextSize = inputs.size ?? 20
    const next = makeHistoryConfig(
      client,
      inputs.resource,
      inputs.id,
      inputs.row,
      nextSize,
      inputs.enabled,
      inputs.session,
      inputs.errors,
      inputs.labels,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      Object.is(inputs.id, id) &&
      Object.is(inputs.row, row) &&
      nextSize === size &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.labels === labels &&
      next.queryEnabled === current.queryEnabled &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(
      inputs.resource,
      next.decision,
      next.queryEnabled,
      inputs.session,
      observer.getOptimisticResult(next.options),
    )
  }

  const controller: ResourceHistoryController<T> = {
    ...base,
    loadMore: base.actions.loadMore,
    refetch: base.actions.refetch,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a record's revision history built on `defineController`: checks `ResourceAction.history`
 * permission, paginates revisions via `InfiniteQueryObserver`, computes field diffs, and supports `loadMore()`,
 * `refetch()`, `settled()` and `reset()`, with no React dependency. `useResourceHistory` is a thin React binding
 * over the same controller.
 */
export function createResourceHistory<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  options: ResourceHistoryControllerOptions<T>,
): ResourceHistoryController<T> {
  return createResourceHistoryBinding(resource, id, options).controller
}
