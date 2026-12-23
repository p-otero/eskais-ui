import { notifyManager, QueryObserver, type QueryKey, type QueryObserverResult } from "@tanstack/query-core"

import { defineController, type ControllerContext } from "../controller/controller.ts"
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
  type ResourceListActions,
  type ResourceListBinding,
  type ResourceListBindingInputs,
  type ResourceListController,
  type ResourceListControllerOptions,
  type ResourceListSnapshot,
  type TotalInfo,
} from "./list-controller-options.ts"
import { applyNewRows, markOwnChange, newRowsOf, subscribeNewRows } from "./new-rows.ts"

export type {
  ResourceListActions,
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

  const currentViewState = (activeView: View<T, F, Id> | undefined): ViewState<F> =>
    activeView !== undefined ? activeView.getState() : own

  let current = makePageConfig(client, resource, session, errors, policy, view, currentViewState(view), fixed, enabled)
  const pageObserver = new QueryObserver<Page<T>, Error, Page<T>, Page<T>, QueryKey>(client, current.page.options)

  let countObserver: QueryObserver<number, Error, number, number, QueryKey> | undefined
  let lastCountSince = 0
  let lastCountHash = ""

  const readSince = (pageKey: QueryKey): number => client.getQueryState(pageKey)?.dataUpdatedAt ?? 0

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

  const readCountValue = (): number =>
    policy.newRowsCount === undefined ? 0 : (ensureCountObserver()?.getCurrentResult().data ?? 0)

  let stopView: (() => void) | undefined
  let stopCount: (() => void) | undefined
  let stopCache: (() => void) | undefined
  let ctrlCtx: ControllerContext | undefined
  let batchedNotify: (() => void) | undefined

  function syncCountSubscription() {
    if (ctrlCtx === undefined || !ctrlCtx.isActive()) return
    if (policy.newRowsCount === undefined) {
      stopCount?.()
      stopCount = undefined
      stopCache?.()
      stopCache = undefined
      return
    }
    const observer = ensureCountObserver()
    if (observer !== undefined && stopCount === undefined && batchedNotify !== undefined) {
      stopCount = observer.subscribe(batchedNotify)
    }
    if (stopCache === undefined) {
      stopCache = client.getQueryCache().subscribe(
        notifyManager.batchCalls(() => {
          const since = readSince(current.page.queryKey)
          if (since !== lastCountSince) {
            ensureCountObserver()
            ctrlCtx?.notify()
          }
        }),
      )
    }
  }

  function refreshQueryOptions() {
    current = makePageConfig(client, resource, session, errors, policy, view, currentViewState(view), fixed, enabled)
    pageObserver.setOptions(current.page.options)
    if (policy.newRowsCount !== undefined) ensureCountObserver()
    syncCountSubscription()
  }

  function syncViewSubscription() {
    stopView?.()
    stopView = undefined
    if (ctrlCtx === undefined || !ctrlCtx.isActive() || view === undefined) return
    stopView = view.subscribe(() => {
      refreshQueryOptions()
      ctrlCtx?.notify()
    })
  }

  const base = defineController<ResourceListSnapshot<T, F, S>, ResourceListActions<F>>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)
      batchedNotify = batched

      ctx.isBusy(
        () => pageObserver.getCurrentResult().isFetching,
        () => pageObserver.getCurrentQuery().queryHash,
      )

      ctx.effect(() => {
        const stopPage = pageObserver.subscribe(batched)
        pageObserver.updateResult()
        const stopNewRows = subscribeNewRows(client, ctx.notify)
        syncViewSubscription()
        syncCountSubscription()
        return () => {
          stopPage()
          stopNewRows()
          stopView?.()
          stopView = undefined
          stopCount?.()
          stopCount = undefined
          stopCache?.()
          stopCache = undefined
        }
      })

      ctx.onReset(() => {
        if (view !== undefined) {
          view.setState({ ...view.initialState(), columns: undefined, view: undefined })
        } else {
          own = initialViewState(resource)
        }
        refreshQueryOptions()
      })

      const setState = (patch: Partial<ViewState<F>>): void => {
        if (ctx.isDisposed()) return
        if (view !== undefined) {
          view.setState(patch)
          if (!ctx.isActive()) refreshQueryOptions()
          return
        }
        own = { ...own, ...patch }
        refreshQueryOptions()
        ctx.notify()
      }

      const refetch = (): void => {
        if (!ctx.isDisposed()) void pageObserver.refetch()
      }

      const showNewRows = (): void => {
        if (ctx.isDisposed()) return
        if (readCountValue() > 0) {
          markOwnChange(client, resource.key)
          void client.refetchQueries({ queryKey: current.page.queryKey, exact: true })
        } else {
          void applyNewRows(client, current.page.queryKey)
        }
      }

      return {
        read: () => {
          const result = ctx.isActive()
            ? pageObserver.getCurrentResult()
            : pageObserver.getOptimisticResult(current.page.options)
          return buildSnapshot(
            resource,
            currentViewState(view),
            result,
            newRowsOf(client, current.page.queryKey),
            readCountValue(),
          )
        },
        readServer: () => {
          const result = pageObserver.getOptimisticResult(current.page.options)
          return buildSnapshot(resource, currentViewState(view), result, 0, 0)
        },
        actions: { setState, refetch, showNewRows },
      }
    },
    {
      autoStart: options.autoStart,
      equal: sameSnapshot,
      scope: options.scope,
      name: "list",
      resource: initialResource.key,
    },
  )

  function sync(inputs: ResourceListBindingInputs<T, Id, F, S>): void {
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
    ctrlCtx?.notify()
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
    if (matchesCommitted) return base.getState()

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
    ...base,
    setState: base.actions.setState,
    refetch: base.actions.refetch,
    showNewRows: base.actions.showNewRows,
    get resourceKey() {
      return resource.key
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a resource's paged list, built on `defineController`: owns view state (or follows an
 * external `View`), TanStack's `QueryObserver`, held and counted new rows, rate-limited polling and typed summaries,
 * with no React dependency. `useResourceList` is a thin React binding over the same controller.
 */
export function createResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: ResourceListControllerOptions<T, Id, F>,
): ResourceListController<T, Id, F, S> {
  return createResourceListBinding(resource, options).controller
}
