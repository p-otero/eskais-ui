import {
  InfiniteQueryObserver,
  notifyManager,
  QueryObserver,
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
import type { Page, PagePosition, SortSpec } from "../core/contracts.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { refreshPolicy } from "../resource/resource.ts"
import { isSummarized, type ResourceSummarized } from "../resource/resource-summary.ts"
import type { RefreshPolicy, Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import {
  dedupeFeedRows,
  makeFeedConfig,
  makeFeedPollOptions,
  sameFeedPolicy,
  type FeedData,
} from "./feed-controller-options.ts"

export type ResourceFeedSnapshot<T, S = undefined> = {
  /** Every page read so far, each row once. */
  rows: T[]
  /** The first page's, the one a poll reads again. */
  summary: S | undefined
  hasMore: boolean
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
}

export type ResourceFeedControllerActions = {
  /** Does nothing while a page is loading or when there's none. */
  loadMore: () => void
  refetch: () => void
}

export type ResourceFeedControllerOptions<F> = {
  client: QueryClient
  filter?: Partial<F> | undefined
  search?: string | undefined
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[] | undefined
  /** Default 25. */
  size?: number | undefined
  enabled?: boolean | undefined
  refresh?: RefreshPolicy | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type ResourceFeedController<T, S = undefined> = Controller<
  ResourceFeedSnapshot<T, S>,
  ResourceFeedControllerActions
> &
  ResourceFeedControllerActions & {
    readonly resourceKey: string
  }

export type ResourceFeedBindingInputs<T, Id, F, S = undefined> = {
  resource: Resource<T, Id, F> & ResourceSummarized<S>
  filter: Partial<F> | undefined
  search: string | undefined
  sort: readonly SortSpec[] | undefined
  size: number | undefined
  enabled: boolean
  refresh: RefreshPolicy | undefined
  session: Session | undefined
  errors: Errors
}

export type ResourceFeedBinding<T, Id, F, S = undefined> = {
  controller: ResourceFeedController<T, S>
  snapshotFor: (inputs: ResourceFeedBindingInputs<T, Id, F, S>) => ResourceFeedSnapshot<T, S>
  sync: (inputs: ResourceFeedBindingInputs<T, Id, F, S>) => void
}

function sameSnapshot<T, S>(a: ResourceFeedSnapshot<T, S>, b: ResourceFeedSnapshot<T, S>): boolean {
  return (
    Object.is(a.rows, b.rows) &&
    Object.is(a.summary, b.summary) &&
    a.hasMore === b.hasMore &&
    a.isLoading === b.isLoading &&
    a.isFetching === b.isFetching &&
    a.isLoadingMore === b.isLoadingMore &&
    Object.is(a.error, b.error)
  )
}

export function createResourceFeedBinding<T, Id, F, S = undefined>(
  initialResource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: ResourceFeedControllerOptions<F>,
): ResourceFeedBinding<T, Id, F, S> {
  const { client } = options
  let resource = initialResource
  let filter = options.filter
  let search = options.search
  let sort = options.sort
  let size = options.size ?? 25
  let enabled = options.enabled !== false
  let policy = refreshPolicy(resource, options.refresh)
  let session = options.session
  let errors = options.errors ?? defineErrors()

  let current = makeFeedConfig(client, resource, filter, search, sort, size, enabled, policy, session, errors)
  const observer = new InfiniteQueryObserver<Page<T>, Error, FeedData<T>, QueryKey, PagePosition>(
    client,
    current.options,
  )

  let pollObserver: QueryObserver<Page<T>, Error, Page<T>, Page<T>, QueryKey> | undefined
  let stopPoll: (() => void) | undefined
  let lastPollHash = ""
  let lastPollEnabled = false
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

  let cachedPages: readonly Page<T>[] | undefined
  let cachedResource: Resource<T, Id, F> | undefined
  let cachedRows: T[] = []
  function rowsOf(targetResource: Resource<T, Id, F>, pages: readonly Page<T>[] | undefined): T[] {
    if (pages === cachedPages && targetResource === cachedResource) return cachedRows
    cachedPages = pages
    cachedResource = targetResource
    cachedRows = dedupeFeedRows(targetResource, pages)
    return cachedRows
  }

  function syncPolling(): void {
    const active = ctrlCtx?.isActive() === true
    const shouldPoll = active && enabled && policy.interval !== false && observer.getCurrentResult().isSuccess
    if (!shouldPoll) {
      stopPoll?.()
      stopPoll = undefined
      lastPollEnabled = false
      return
    }
    const built = makeFeedPollOptions(client, current.queryKey, policy.interval, true, current.readFirst)
    if (pollObserver === undefined) {
      pollObserver = new QueryObserver<Page<T>, Error, Page<T>, Page<T>, QueryKey>(client, built.options)
      lastPollHash = built.queryHash
    } else if (built.queryHash !== lastPollHash || !lastPollEnabled) {
      lastPollHash = built.queryHash
      pollObserver.setOptions(built.options)
    }
    lastPollEnabled = true
    if (stopPoll === undefined) {
      stopPoll = pollObserver.subscribe(() => undefined)
      pollObserver.updateResult()
    }
  }

  function buildSnapshot(
    targetResource: Resource<T, Id, F> & ResourceSummarized<S>,
    targetEnabled: boolean,
    result: InfiniteQueryObserverResult<FeedData<T>, Error>,
  ): ResourceFeedSnapshot<T, S> {
    const pages = result.data?.pages
    return {
      rows: rowsOf(targetResource, pages),
      summary: isSummarized(targetResource, pages?.[0]) ? pages[0].summary : undefined,
      hasMore: result.hasNextPage,
      isLoading: targetEnabled && result.isPending,
      isFetching: result.isFetching,
      isLoadingMore: result.isFetchingNextPage,
      error: mapError(result.error),
    }
  }

  const base = defineController<ResourceFeedSnapshot<T, S>, ResourceFeedControllerActions>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(() => {
        syncPolling()
        ctx.notify()
      })

      ctx.isBusy(
        () => observer.getCurrentResult().isFetching,
        () => observer.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stop = observer.subscribe(batched)
        observer.updateResult()
        syncPolling()
        return () => {
          stop()
          stopPoll?.()
          stopPoll = undefined
          lastPollEnabled = false
        }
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
          return buildSnapshot(resource, enabled, result)
        },
        readServer: () => buildSnapshot(resource, enabled, observer.getOptimisticResult(current.options)),
        actions: { loadMore, refetch },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "feed",
      resource: initialResource.key,
    },
  )

  function sync(inputs: ResourceFeedBindingInputs<T, Id, F, S>): void {
    const nextSize = inputs.size ?? 25
    const nextPolicy = refreshPolicy(inputs.resource, inputs.refresh)
    const next = makeFeedConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.search,
      inputs.sort,
      nextSize,
      inputs.enabled,
      nextPolicy,
      inputs.session,
      inputs.errors,
    )
    const unchanged =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      sameFeedPolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (unchanged) return

    resource = inputs.resource
    filter = inputs.filter
    search = inputs.search
    sort = inputs.sort
    size = nextSize
    enabled = inputs.enabled
    policy = nextPolicy
    session = inputs.session
    errors = inputs.errors
    current = next
    observer.setOptions(next.options)
    syncPolling()
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: ResourceFeedBindingInputs<T, Id, F, S>): ResourceFeedSnapshot<T, S> {
    const nextSize = inputs.size ?? 25
    const nextPolicy = refreshPolicy(inputs.resource, inputs.refresh)
    const next = makeFeedConfig(
      client,
      inputs.resource,
      inputs.filter,
      inputs.search,
      inputs.sort,
      nextSize,
      inputs.enabled,
      nextPolicy,
      inputs.session,
      inputs.errors,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      sameFeedPolicy(policy, nextPolicy) &&
      next.queryHash === current.queryHash
    if (matchesCommitted) return base.getState()
    return buildSnapshot(inputs.resource, inputs.enabled, observer.getOptimisticResult(next.options))
  }

  const controller: ResourceFeedController<T, S> = {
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
 * Headless controller for an infinite cursor/page `Resource` feed built on `defineController`: deduplicates rows
 * across pages, exposes typed `summary`, supports rate-limited first-page polling, `loadMore()`, `refetch()`,
 * `settled()` and `reset()`, with no React dependency. `useResourceFeed` is a thin React binding over the same
 * controller.
 */
export function createResourceFeed<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: ResourceFeedControllerOptions<F>,
): ResourceFeedController<T, S> {
  return createResourceFeedBinding(resource, options).controller
}
