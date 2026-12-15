import { notifyManager, QueryObserver, type QueryKey, type QueryObserverResult } from "@tanstack/react-query"

import type { Page } from "../core/contracts.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors } from "../errors/define-errors.ts"
import { refreshPolicy, type Resource } from "../resource/resource.ts"
import { isSummarized, type ResourceSummarized } from "../resource/resource-summary.ts"
import type { View, ViewState } from "../view/view.ts"
import {
  emptyFilter,
  initialViewState,
  makeCountConfig,
  makePageConfig,
  samePolicy,
  sameTotal,
  totalOf,
  type ResourceListBinding,
  type ResourceListBindingInputs,
  type ResourceListController,
  type ResourceListControllerOptions,
  type ResourceListSnapshot,
  type TotalInfo,
} from "./list-controller-options.ts"
import { applyNewRows, markOwnChange, newRowsOf, subscribeNewRows } from "./new-rows.ts"

export type {
  ResourceListBinding,
  ResourceListBindingInputs,
  ResourceListController,
  ResourceListControllerOptions,
  ResourceListSnapshot,
  TotalInfo,
}

export function createResourceListBinding<T, Id, F, S = undefined>(
  initialResource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: ResourceListControllerOptions<T, Id, F>,
): ResourceListBinding<T, Id, F, S> {
  const { client } = options
  const emptyRows: T[] = []
  let resource = initialResource
  let session = options.session
  let errors = options.errors ?? defineErrors()
  let view = options.view
  let fixed: Partial<F> = options.filter ?? emptyFilter
  let enabled = options.enabled !== false
  let policy = refreshPolicy(resource, options.refresh)
  let own: ViewState<F> = initialViewState(resource)
  let disposed = false

  function currentViewState(activeView: View<T, F, Id> | undefined): ViewState<F> {
    return activeView !== undefined ? activeView.getState() : own
  }

  let current = makePageConfig(client, resource, session, errors, policy, view, currentViewState(view), fixed, enabled)
  const pageObserver = new QueryObserver<Page<T>, Error, Page<T>, Page<T>, QueryKey>(client, current.page.options)

  let countObserver: QueryObserver<number, Error, number, number, QueryKey> | undefined
  let lastCountSince = 0
  let lastCountHash = ""

  function readSince(pageKey: QueryKey): number {
    return client.getQueryState(pageKey)?.dataUpdatedAt ?? 0
  }

  function ensureCountObserver(): QueryObserver<number, Error, number, number, QueryKey> | undefined {
    if (policy.newRowsCount === undefined) return undefined
    const since = readSince(current.page.queryKey)
    const built = makeCountConfig(client, session, errors, policy, current.page.queryKey, current.query, since)
    if (countObserver === undefined) {
      countObserver = new QueryObserver<number, Error, number, number, QueryKey>(client, built.options)
      lastCountSince = since
      lastCountHash = built.queryHash
    } else if (since !== lastCountSince || built.queryHash !== lastCountHash) {
      lastCountSince = since
      lastCountHash = built.queryHash
      countObserver.setOptions(built.options)
    }
    return countObserver
  }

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

  function buildSnapshot(
    targetResource: Resource<T, Id, F> & ResourceSummarized<S>,
    state: ViewState<F>,
    result: QueryObserverResult<Page<T>, Error>,
    heldCount: number,
    countedCount: number,
  ): ResourceListSnapshot<T, F, S> {
    const page = result.data
    return {
      rows: page?.items ?? emptyRows,
      total: totalOf(page),
      summary: isSummarized(targetResource, page) ? page.summary : undefined,
      state,
      isLoading: result.isPending,
      isFetching: result.isFetching,
      error: mapError(result.error),
      newRows: heldCount + countedCount,
    }
  }

  function sameSnapshot(a: ResourceListSnapshot<T, F, S>, b: ResourceListSnapshot<T, F, S>): boolean {
    return (
      Object.is(a.rows, b.rows) &&
      sameTotal(a.total, b.total) &&
      Object.is(a.summary, b.summary) &&
      Object.is(a.state, b.state) &&
      a.isLoading === b.isLoading &&
      a.isFetching === b.isFetching &&
      Object.is(a.error, b.error) &&
      a.newRows === b.newRows
    )
  }

  function readCountValue(): number {
    if (policy.newRowsCount === undefined) return 0
    return ensureCountObserver()?.getCurrentResult().data ?? 0
  }

  function computeCurrentSnapshot(): ResourceListSnapshot<T, F, S> {
    const result = active ? pageObserver.getCurrentResult() : pageObserver.getOptimisticResult(current.page.options)
    return buildSnapshot(
      resource,
      currentViewState(view),
      result,
      newRowsOf(client, current.page.queryKey),
      readCountValue(),
    )
  }

  let active = false
  let autoStarted = false
  const listeners = new Set<() => void>()
  const settledWaiters = new Set<() => void>()
  let stopPage: (() => void) | undefined
  let stopView: (() => void) | undefined
  let stopNewRows: (() => void) | undefined
  let stopCount: (() => void) | undefined
  let stopCache: (() => void) | undefined

  let cachedSnapshot: ResourceListSnapshot<T, F, S> = computeCurrentSnapshot()

  function flushSettledIfIdle() {
    if (settledWaiters.size === 0 || pageObserver.getCurrentResult().isFetching) return
    for (const resolve of settledWaiters) resolve()
    settledWaiters.clear()
  }

  function emit() {
    const next = computeCurrentSnapshot()
    flushSettledIfIdle()
    if (sameSnapshot(cachedSnapshot, next)) return
    cachedSnapshot = next
    for (const listener of listeners) listener()
  }

  const batchedEmit = notifyManager.batchCalls(emit)

  function syncCountSubscription() {
    if (!active) return
    if (policy.newRowsCount === undefined) {
      stopCount?.()
      stopCount = undefined
      stopCache?.()
      stopCache = undefined
      return
    }
    const observer = ensureCountObserver()
    if (observer !== undefined && stopCount === undefined) stopCount = observer.subscribe(batchedEmit)
    if (stopCache === undefined) {
      stopCache = client.getQueryCache().subscribe(
        notifyManager.batchCalls(() => {
          const since = readSince(current.page.queryKey)
          if (since !== lastCountSince) {
            ensureCountObserver()
            emit()
          }
        }),
      )
    }
  }

  function syncViewSubscription() {
    stopView?.()
    stopView = undefined
    if (!active || view === undefined) return
    stopView = view.subscribe(() => {
      refreshQueryOptions()
      emit()
    })
  }

  function refreshQueryOptions() {
    current = makePageConfig(client, resource, session, errors, policy, view, currentViewState(view), fixed, enabled)
    pageObserver.setOptions(current.page.options)
    if (policy.newRowsCount !== undefined) ensureCountObserver()
    syncCountSubscription()
  }

  function activate() {
    if (active || disposed) return
    active = true
    stopPage = pageObserver.subscribe(batchedEmit)
    pageObserver.updateResult()
    stopNewRows = subscribeNewRows(client, emit)
    syncViewSubscription()
    syncCountSubscription()
    const next = computeCurrentSnapshot()
    if (!sameSnapshot(cachedSnapshot, next)) cachedSnapshot = next
  }

  function deactivate() {
    if (!active) return
    active = false
    stopPage?.()
    stopPage = undefined
    stopView?.()
    stopView = undefined
    stopNewRows?.()
    stopNewRows = undefined
    stopCount?.()
    stopCount = undefined
    stopCache?.()
    stopCache = undefined
  }

  if (options.autoStart !== false) {
    autoStarted = true
    activate()
  }

  function subscribe(listener: () => void): () => void {
    if (disposed) return () => {}
    listeners.add(listener)
    activate()
    return () => {
      listeners.delete(listener)
      if (!autoStarted && listeners.size === 0) deactivate()
    }
  }

  function getState(): ResourceListSnapshot<T, F, S> {
    const next = computeCurrentSnapshot()
    if (!sameSnapshot(cachedSnapshot, next)) cachedSnapshot = next
    return cachedSnapshot
  }

  function getServerState(): ResourceListSnapshot<T, F, S> {
    const result = pageObserver.getOptimisticResult(current.page.options)
    const next = buildSnapshot(resource, currentViewState(view), result, 0, 0)
    if (!sameSnapshot(cachedSnapshot, next)) cachedSnapshot = next
    return cachedSnapshot
  }

  function setState(patch: Partial<ViewState<F>>): void {
    if (disposed) return
    if (view !== undefined) {
      view.setState(patch)
      if (!active) refreshQueryOptions()
      return
    }
    own = { ...own, ...patch }
    refreshQueryOptions()
    emit()
  }

  function refetch(): void {
    if (!disposed) void pageObserver.refetch()
  }

  function showNewRows(): void {
    if (disposed) return
    if (readCountValue() > 0) {
      markOwnChange(client, resource.key)
      void client.refetchQueries({ queryKey: current.page.queryKey, exact: true })
    } else {
      void applyNewRows(client, current.page.queryKey)
    }
  }

  function settled(): Promise<void> {
    if (disposed) return Promise.resolve()
    if (!active) activate()
    if (!pageObserver.getCurrentResult().isFetching) return Promise.resolve()
    return new Promise((resolve) => {
      settledWaiters.add(resolve)
    })
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    autoStarted = false
    deactivate()
    listeners.clear()
    for (const resolve of settledWaiters) resolve()
    settledWaiters.clear()
  }

  function sync(inputs: ResourceListBindingInputs<T, Id, F, S>): void {
    if (disposed) return
    const nextFilter = inputs.filter ?? emptyFilter
    const nextPolicy = refreshPolicy(inputs.resource, inputs.refresh)
    const next = makePageConfig(
      client,
      inputs.resource,
      inputs.session,
      inputs.errors,
      nextPolicy,
      inputs.view,
      currentViewState(inputs.view),
      nextFilter,
      inputs.enabled,
    )
    const viewChanged = inputs.view !== view
    const unchanged =
      inputs.resource === resource &&
      inputs.session === session &&
      inputs.errors === errors &&
      !viewChanged &&
      inputs.enabled === enabled &&
      samePolicy(policy, nextPolicy) &&
      next.page.queryHash === current.page.queryHash
    if (unchanged) return

    resource = inputs.resource
    session = inputs.session
    errors = inputs.errors
    view = inputs.view
    fixed = nextFilter
    enabled = inputs.enabled
    policy = nextPolicy
    current = next
    if (viewChanged) syncViewSubscription()
    pageObserver.setOptions(next.page.options)
    if (policy.newRowsCount !== undefined) ensureCountObserver()
    syncCountSubscription()
    emit()
  }

  function snapshotFor(inputs: ResourceListBindingInputs<T, Id, F, S>): ResourceListSnapshot<T, F, S> {
    const nextFilter = inputs.filter ?? emptyFilter
    const nextPolicy = refreshPolicy(inputs.resource, inputs.refresh)
    const next = makePageConfig(
      client,
      inputs.resource,
      inputs.session,
      inputs.errors,
      nextPolicy,
      inputs.view,
      currentViewState(inputs.view),
      nextFilter,
      inputs.enabled,
    )
    const matchesCommitted =
      inputs.resource === resource &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.view === view &&
      inputs.enabled === enabled &&
      samePolicy(policy, nextPolicy) &&
      next.page.queryHash === current.page.queryHash
    if (matchesCommitted) return getState()

    const result = pageObserver.getOptimisticResult(next.page.options)
    const held = newRowsOf(client, next.page.queryKey)
    const counted =
      nextPolicy.newRowsCount === undefined
        ? 0
        : (countObserver?.getOptimisticResult(
            makeCountConfig(
              client,
              inputs.session,
              inputs.errors,
              nextPolicy,
              next.page.queryKey,
              next.query,
              readSince(next.page.queryKey),
            ).options,
          ).data ?? 0)
    return buildSnapshot(inputs.resource, currentViewState(inputs.view), result, held, counted)
  }

  const controller: ResourceListController<T, Id, F, S> = {
    getState,
    getServerState,
    subscribe,
    setState,
    refetch,
    showNewRows,
    settled,
    dispose,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a resource's paged list: owns view state (or follows an external `View`), TanStack's
 * `QueryObserver`, held and counted new rows, rate-limited polling and typed summaries, with no React dependency.
 * `useResourceList` is a thin React binding over the same controller.
 */
export function createResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: ResourceListControllerOptions<T, Id, F>,
): ResourceListController<T, Id, F, S> {
  return createResourceListBinding(resource, options).controller
}
