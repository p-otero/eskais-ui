import { hashKey, type DefaultedQueryObserverOptions, type QueryClient, type QueryKey } from "@tanstack/query-core"

import type { Controller, ControllerScope } from "../controller/controller.ts"
import { Operation, ResourceAction, TotalKind } from "../core/constants.ts"
import type { CallContext, Page, Query } from "../core/contracts.ts"
import { isAllowed, refusalError } from "../core/decision.ts"
import type { ServiceError } from "../core/errors.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { RefreshPolicy, Resource } from "../resource/resource.ts"
import { listPage, type ResourceSummarized } from "../resource/resource-summary.ts"
import type { ResolvedRefresh } from "../resource/resource-types.ts"
import { sessionScope } from "../session/scope.ts"
import type { View, ViewState } from "../view/view.ts"
import { keptData } from "./kept-data.ts"
import { resourcePageKey } from "./keys.ts"
import { heldRead } from "./new-rows.ts"
import { politeInterval, politeRead, refreshOptions } from "./polling.ts"

const pageMeta = { serverData: "page" }
const defaultCountInterval = 30_000

export const emptyFilter = {}

export type TotalInfo =
  | { kind: typeof TotalKind.exact; value: number }
  | { kind: typeof TotalKind.estimate; value: number }
  | { kind: typeof TotalKind.none }

export function totalOf(page: Page<unknown> | undefined): TotalInfo {
  if (page?.total !== undefined) return { kind: TotalKind.exact, value: page.total }
  if (page?.totalEstimate !== undefined) return { kind: TotalKind.estimate, value: page.totalEstimate }
  return { kind: TotalKind.none }
}

export function sameTotal(a: TotalInfo, b: TotalInfo): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === TotalKind.none || b.kind === TotalKind.none) return true
  return a.value === b.value
}

export function samePolicy(a: ResolvedRefresh, b: ResolvedRefresh): boolean {
  return (
    a.onFocus === b.onFocus &&
    a.onReconnect === b.onReconnect &&
    a.interval === b.interval &&
    a.staleTime === b.staleTime &&
    a.newRows === b.newRows &&
    a.newRowsCount === b.newRowsCount
  )
}

export type ResourceListSnapshot<T, F, S = undefined> = {
  rows: T[]
  total: TotalInfo
  /** What the answer says over every row that matches, from the page the rows are of; typed by the resource's `summary.schema`. */
  summary: S | undefined
  state: ViewState<F>
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  /**
   * Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`, and the rows
   * `refresh.newRowsCount` counts.
   */
  newRows: number
}

export type ResourceListControllerOptions<T, Id, F> = {
  client: QueryClient
  session?: CallContext["session"] | undefined
  errors?: Errors | undefined
  view?: View<T, F, Id> | undefined
  filter?: Partial<F> | undefined
  enabled?: boolean | undefined
  refresh?: RefreshPolicy | undefined
  /**
   * `true` (default) subscribes and starts reading immediately, for headless code and tests.
   * `false` waits for the first `subscribe()` listener and stops when the last unsubscribes, for React SSR and
   * StrictMode.
   */
  autoStart?: boolean | undefined
  /** Optional controller scope for atomic test resets and leak checks. */
  scope?: ControllerScope | undefined
}

export type ResourceListActions<F> = {
  setState: (patch: Partial<ViewState<F>>) => void
  refetch: () => void
  showNewRows: () => void
}

export type ResourceListController<T, Id, F, S = undefined> = Controller<
  ResourceListSnapshot<T, F, S>,
  ResourceListActions<F>
> &
  ResourceListActions<F> & {
    readonly resourceKey: string
    readonly idOf?: ((row: T) => Id) | undefined
  }

export type ResourceListBindingInputs<T, Id, F, S = undefined> = {
  resource: Resource<T, Id, F> & ResourceSummarized<S>
  session: CallContext["session"]
  errors: Errors
  view: View<T, F, Id> | undefined
  filter: Partial<F> | undefined
  enabled: boolean
  refresh: RefreshPolicy | undefined
}

export type ResourceListBinding<T, Id, F, S = undefined> = {
  controller: ResourceListController<T, Id, F, S>
  /** Pure read for the current render's inputs, before `sync` commits in an effect. */
  snapshotFor: (inputs: ResourceListBindingInputs<T, Id, F, S>) => ResourceListSnapshot<T, F, S>
  /** Commits updated inputs from a React render (no-op when nothing changed). */
  sync: (inputs: ResourceListBindingInputs<T, Id, F, S>) => void
}

export type BuiltPage<T> = {
  queryKey: QueryKey
  queryHash: string
  options: DefaultedQueryObserverOptions<Page<T>, Error, Page<T>, Page<T>, QueryKey>
}

export type BuiltCount = {
  queryHash: string
  options: DefaultedQueryObserverOptions<number, Error, number, number, QueryKey>
}

export function initialViewState<T, Id, F>(resource: Resource<T, Id, F>): ViewState<F> {
  return {
    filter: {},
    search: "",
    sort: resource.defaultSort,
    page: 1,
    size: 25,
  }
}

export function buildQuery<T, Id, F>(
  resource: Resource<T, Id, F>,
  view: View<T, F, Id> | undefined,
  state: ViewState<F>,
  fixed: Partial<F>,
): Query<F> {
  const base = view !== undefined ? view.filter() : state.filter
  const filter = resource.filterOf({ ...base, ...fixed })
  return {
    filter,
    search: state.search === "" ? undefined : state.search,
    sort: state.sort,
    size: state.size,
    position: { page: state.page },
  }
}

function readable<T, Id, F, R>(resource: Resource<T, Id, F>, session: CallContext["session"], read: () => R): R {
  const decision = resource.check(ResourceAction.list, undefined, { session })
  if (!isAllowed(decision)) throw refusalError(ResourceAction.list, decision)
  return read()
}

export function makePageConfig<T, Id, F, S>(
  client: QueryClient,
  targetResource: Resource<T, Id, F> & ResourceSummarized<S>,
  targetSession: CallContext["session"],
  targetErrors: Errors,
  targetPolicy: ResolvedRefresh,
  targetView: View<T, F, Id> | undefined,
  state: ViewState<F>,
  targetFilter: Partial<F>,
  targetEnabled: boolean,
): { query: Query<F>; page: BuiltPage<T> } {
  const query = buildQuery(targetResource, targetView, state, targetFilter)
  const scope = sessionScope(targetSession)
  const queryKey: QueryKey = [...resourcePageKey(targetResource, query), scope]
  const defaulted = client.defaultQueryOptions<Page<T>, Error, Page<T>, Page<T>, QueryKey>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, () =>
        heldRead(client, targetResource, queryKey, targetPolicy.newRows, () =>
          targetErrors.run(
            (call) => readable(targetResource, targetSession, () => listPage(targetResource, query, call)),
            {
              operation: Operation.query,
              signal: context.signal,
              session: targetSession,
            },
          ),
        ),
      ),
    retry: false,
    enabled: targetEnabled,
    ...refreshOptions(targetPolicy),
    placeholderData: keptData(targetResource.queryKey, [scope]),
    meta: pageMeta,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return {
    query,
    page: {
      queryKey,
      queryHash: hashKey(queryKey),
      options: defaulted,
    },
  }
}

export function makeCountConfig<F>(
  client: QueryClient,
  targetSession: CallContext["session"],
  targetErrors: Errors,
  targetPolicy: ResolvedRefresh,
  pageKey: QueryKey,
  query: Query<F>,
  since: number,
): BuiltCount {
  const source = targetPolicy.newRowsCount
  const every = source?.interval ?? (targetPolicy.interval === false ? defaultCountInterval : targetPolicy.interval)
  const countKey: QueryKey = [...pageKey, "newRowsCount", source?.key ?? "", since]
  const defaulted = client.defaultQueryOptions<number, Error, number, number, QueryKey>({
    queryKey: countKey,
    queryFn: (context) =>
      politeRead(context, () =>
        targetErrors.run(
          (call) =>
            source !== undefined
              ? source.count({ ...call, since: new Date(since), filter: query.filter, search: query.search })
              : Promise.resolve(0),
          {
            operation: Operation.query,
            signal: context.signal,
            session: targetSession,
          },
        ),
      ),
    enabled: source !== undefined && since > 0,
    // Perf: no request as the list reads its page; the first count comes one interval later.
    initialData: 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: politeInterval(every),
    refetchIntervalInBackground: false,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return {
    queryHash: hashKey(countKey),
    options: defaulted,
  }
}
