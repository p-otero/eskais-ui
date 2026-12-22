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
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { defineErrors, type Errors } from "../errors/define-errors.ts"
import { appLocale } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Dashboard, ResolvedTile } from "../metric/dashboard.ts"
import type { AnyMetric, MetricValue } from "../metric/metric.ts"
import { scopedKey } from "../session/scope.ts"
import type { Session } from "../session/session.ts"

export type DashboardTileState = ResolvedTile & {
  value: MetricValue | undefined
  isLoading: boolean
  error: ServiceError | undefined
}

export type DashboardSnapshot = {
  /** Worded in the layer's language. */
  dashboard: Dashboard
  /** The tiles the session may read, each with its value. */
  tiles: readonly DashboardTileState[]
  isLoading: boolean
  /** The end of the periods the values cover. */
  now: number
}

export type DashboardControllerActions = {
  refetch: () => void
  /** Changes the period end timestamp and reloads every tile for the new window. */
  setNow: (next: Date | number) => void
}

export type DashboardControllerOptions = {
  client: QueryClient
  /** The end of every period: the time it was created by default. */
  now?: Date | number | undefined
  enabled?: boolean | undefined
  session?: Session | undefined
  errors?: Errors | undefined
  locale?: Locale | undefined
  autoStart?: boolean | undefined
  scope?: ControllerScope | undefined
}

export type DashboardController = Controller<DashboardSnapshot, DashboardControllerActions> &
  DashboardControllerActions & {
    readonly dashboardId: string
  }

export type DashboardBindingInputs = {
  source: Dashboard
  now: number
  enabled: boolean
  session: Session | undefined
  errors: Errors
  locale: Locale
}

export type DashboardBinding = {
  controller: DashboardController
  snapshotFor: (inputs: DashboardBindingInputs) => DashboardSnapshot
  sync: (inputs: DashboardBindingInputs) => void
}

type MetricLayer = { errors: Errors; session: Session | undefined }
type TileObserverEntry = {
  observer: QueryObserver<MetricValue, Error, MetricValue, MetricValue, QueryKey>
  queryHash: string
  options: DefaultedQueryObserverOptions<MetricValue, Error, MetricValue, MetricValue, QueryKey>
  stop: (() => void) | undefined
  lastRawError: unknown
  lastMappedError: ServiceError | undefined
}

function toTimestamp(value: Date | number | undefined, fallback: number): number {
  if (value === undefined) return fallback
  return value instanceof Date ? value.getTime() : value
}

/**
 * The query a metric's value is cached under: below its resource's key, so a save to the resource reloads it, and
 * the same key as `queryOptionsOf(metric, { me })`, so a tile and the app's own `useQuery` make one request. A new
 * `now` reads it again.
 */
export function metricQuery(metric: AnyMetric, now: number, layer: MetricLayer) {
  return {
    queryKey: scopedKey(metric.key, layer.session),
    queryFn: ({ signal }: { signal: AbortSignal }): Promise<MetricValue> =>
      layer.errors.run((context) => metric.load({ signal: context.signal, session: context.session, now }), {
        operation: Operation.query,
        signal,
        session: layer.session,
      }),
    retry: false,
    staleTime: metric.resource.staleTime,
  }
}

function makeTileOptions(
  client: QueryClient,
  metric: AnyMetric,
  now: number,
  enabled: boolean,
  layer: MetricLayer,
): {
  queryHash: string
  options: DefaultedQueryObserverOptions<MetricValue, Error, MetricValue, MetricValue, QueryKey>
} {
  const query = metricQuery(metric, now, layer)
  const defaulted = client.defaultQueryOptions<MetricValue, Error, MetricValue, MetricValue, QueryKey>({
    ...query,
    enabled,
  })
  // oxlint-disable-next-line no-underscore-dangle -- TanStack Query's QueryObserver flag for synchronous cache reads
  defaulted._optimisticResults = "optimistic"
  return { queryHash: hashKey(query.queryKey), options: defaulted }
}

function sameTile(a: DashboardTileState, b: DashboardTileState): boolean {
  return (
    a.metric === b.metric &&
    a.kind === b.kind &&
    a.span === b.span &&
    Object.is(a.value, b.value) &&
    a.isLoading === b.isLoading &&
    Object.is(a.error, b.error)
  )
}

function sameDashboardSnapshot(a: DashboardSnapshot, b: DashboardSnapshot): boolean {
  return (
    a.dashboard === b.dashboard &&
    a.isLoading === b.isLoading &&
    a.now === b.now &&
    a.tiles.length === b.tiles.length &&
    a.tiles.every((tile, index) => {
      const other = b.tiles[index]
      return other !== undefined && sameTile(tile, other)
    })
  )
}

function fetchingMetrics(tiles: readonly ResolvedTile[], entries: ReadonlyMap<string, TileObserverEntry>): string {
  return tiles
    .flatMap((tile) => {
      const entry = entries.get(tile.metric.id)
      return entry?.observer.getCurrentResult().isFetching === true ? [entry.observer.getCurrentQuery().queryHash] : []
    })
    .join(", ")
}

export function createDashboardBinding(
  initialSource: Dashboard,
  options: DashboardControllerOptions,
): DashboardBinding {
  const { client } = options
  const initialNow = toTimestamp(options.now, Date.now())
  let source = initialSource
  let locale = options.locale ?? appLocale.get()
  let dashboard = source.in(locale)
  let now = initialNow
  let enabled = options.enabled !== false
  let session = options.session
  let errors = options.errors ?? defineErrors()

  const entries = new Map<string, TileObserverEntry>()
  let activeTiles: readonly ResolvedTile[] = []
  let ctrlCtx: ControllerContext | undefined
  let batchedNotify: (() => void) | undefined

  function mapEntryError(entry: TileObserverEntry, raw: unknown): ServiceError | undefined {
    if (raw === null || raw === undefined) {
      entry.lastRawError = null
      entry.lastMappedError = undefined
      return undefined
    }
    if (raw === entry.lastRawError) return entry.lastMappedError
    entry.lastRawError = raw
    entry.lastMappedError = toServiceError(raw)
    return entry.lastMappedError
  }

  function reconcileTiles(): void {
    const tiles = dashboard.tiles({ session })
    activeTiles = tiles
    const keep = new Set<string>()
    const active = ctrlCtx?.isActive() === true
    for (const tile of tiles) {
      const id = tile.metric.id
      keep.add(id)
      const built = makeTileOptions(client, tile.metric, now, enabled, { errors, session })
      const existing = entries.get(id)
      if (existing === undefined) {
        const observer = new QueryObserver<MetricValue, Error, MetricValue, MetricValue, QueryKey>(
          client,
          built.options,
        )
        const entry: TileObserverEntry = {
          observer,
          queryHash: built.queryHash,
          options: built.options,
          stop: undefined,
          lastRawError: null,
          lastMappedError: undefined,
        }
        if (active && batchedNotify !== undefined) {
          entry.stop = observer.subscribe(batchedNotify)
          observer.updateResult()
        }
        entries.set(id, entry)
      } else {
        existing.options = built.options
        existing.queryHash = built.queryHash
        existing.observer.setOptions(built.options)
        if (active && existing.stop === undefined && batchedNotify !== undefined) {
          existing.stop = existing.observer.subscribe(batchedNotify)
          existing.observer.updateResult()
        }
      }
    }
    for (const [id, entry] of entries) {
      if (!keep.has(id)) {
        entry.stop?.()
        entries.delete(id)
      }
    }
  }

  reconcileTiles()

  function readCommitted(useOptimistic: boolean): DashboardSnapshot {
    let anyPending = false
    const tiles: DashboardTileState[] = activeTiles.map((tile) => {
      const entry = entries.get(tile.metric.id)
      const result: QueryObserverResult<MetricValue, Error> | undefined =
        entry === undefined
          ? undefined
          : useOptimistic
            ? entry.observer.getOptimisticResult(entry.options)
            : entry.observer.getCurrentResult()
      const pending = result?.isPending === true
      if (pending) anyPending = true
      return {
        ...tile,
        value: result?.data,
        isLoading: pending && enabled,
        error: entry === undefined ? undefined : mapEntryError(entry, result?.error),
      }
    })
    return {
      dashboard,
      tiles,
      isLoading: enabled && anyPending,
      now,
    }
  }

  const base = defineController<DashboardSnapshot, DashboardControllerActions>(
    (ctx) => {
      ctrlCtx = ctx
      const batched = notifyManager.batchCalls(ctx.notify)
      batchedNotify = batched

      ctx.isBusy(
        () => {
          for (const tile of activeTiles) {
            const entry = entries.get(tile.metric.id)
            if (entry !== undefined && entry.observer.getCurrentResult().isFetching) return true
          }
          return false
        },
        () => fetchingMetrics(activeTiles, entries),
      )

      ctx.effect(() => {
        for (const entry of entries.values()) {
          if (entry.stop === undefined) {
            entry.stop = entry.observer.subscribe(batched)
            entry.observer.updateResult()
          }
        }
        return () => {
          for (const entry of entries.values()) {
            entry.stop?.()
            entry.stop = undefined
          }
        }
      })

      ctx.onReset(() => {
        now = initialNow
        reconcileTiles()
      })

      const refetch = (): void => {
        if (ctx.isDisposed()) return
        for (const tile of activeTiles) {
          const entry = entries.get(tile.metric.id)
          if (entry !== undefined) void entry.observer.refetch()
        }
      }

      const setNow = (next: Date | number): void => {
        if (ctx.isDisposed()) return
        const timestamp = toTimestamp(next, now)
        if (timestamp === now) return
        now = timestamp
        reconcileTiles()
        refetch()
        ctx.notify()
      }

      return {
        read: () => readCommitted(!ctx.isActive()),
        readServer: () => readCommitted(true),
        actions: { refetch, setNow },
      }
    },
    { autoStart: options.autoStart, equal: sameDashboardSnapshot, scope: options.scope, name: "dashboard" },
  )

  function sync(inputs: DashboardBindingInputs): void {
    const unchanged =
      inputs.source === source &&
      inputs.now === now &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.locale === locale
    if (unchanged) return

    const relocalize = inputs.source !== source || inputs.locale !== locale
    source = inputs.source
    locale = inputs.locale
    if (relocalize) dashboard = source.in(locale)
    const moved = inputs.now !== now
    now = inputs.now
    enabled = inputs.enabled
    session = inputs.session
    errors = inputs.errors
    reconcileTiles()
    if (moved && enabled) for (const entry of entries.values()) void entry.observer.refetch()
    ctrlCtx?.notify()
  }

  function snapshotFor(inputs: DashboardBindingInputs): DashboardSnapshot {
    const matchesCommitted =
      inputs.source === source &&
      inputs.now === now &&
      inputs.enabled === enabled &&
      inputs.session === session &&
      inputs.errors === errors &&
      inputs.locale === locale
    if (matchesCommitted) return base.getState()

    const localized = inputs.source === source && inputs.locale === locale ? dashboard : inputs.source.in(inputs.locale)
    const tiles = localized.tiles({ session: inputs.session })
    let anyPending = false
    const resolved: DashboardTileState[] = tiles.map((tile) => {
      const built = makeTileOptions(client, tile.metric, inputs.now, inputs.enabled, {
        errors: inputs.errors,
        session: inputs.session,
      })
      const existing = entries.get(tile.metric.id)
      const observer =
        existing?.observer ??
        new QueryObserver<MetricValue, Error, MetricValue, MetricValue, QueryKey>(client, built.options)
      const result = observer.getOptimisticResult(built.options)
      if (result.isPending) anyPending = true
      return {
        ...tile,
        value: result.data,
        isLoading: result.isPending && inputs.enabled,
        error: result.error === null ? undefined : toServiceError(result.error),
      }
    })
    return {
      dashboard: localized,
      tiles: resolved,
      isLoading: inputs.enabled && anyPending,
      now: inputs.now,
    }
  }

  const controller: DashboardController = {
    ...base,
    refetch: base.actions.refetch,
    setNow: base.actions.setNow,
    get dashboardId() {
      return dashboard.id
    },
  }

  return { controller, snapshotFor, sync }
}

/**
 * Headless controller for a `Dashboard` built on `defineController`: filters readable tiles for the active session,
 * observes each metric under its resource's cache key, reports aggregate `settled()` across all tiles, and supports
 * `setNow()`, `refetch()` and `reset()`, with no React dependency. `useDashboard` is a thin React binding over the
 * same controller.
 */
export function createDashboard(source: Dashboard, options: DashboardControllerOptions): DashboardController {
  return createDashboardBinding(source, options).controller
}
