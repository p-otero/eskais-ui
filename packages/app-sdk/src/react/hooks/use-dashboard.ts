"use client"

import { useQueries } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { Operation } from "../../core/constants.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import type { Dashboard, ResolvedTile } from "../../metric/dashboard.ts"
import type { AnyMetric, MetricValue } from "../../metric/metric.ts"
import { sessionScope, type SessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { Errors } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseDashboardOptions = {
  /** The end of every period: the time it mounted by default. */
  now?: Date | number
  enabled?: boolean
}

export type DashboardTileState = ResolvedTile & {
  value: MetricValue | undefined
  isLoading: boolean
  error: ServiceError | undefined
}

export type DashboardState = {
  /** Worded in the layer's language. */
  dashboard: Dashboard
  /** The tiles the session may read, each with its value. */
  tiles: readonly DashboardTileState[]
  isLoading: boolean
  /** The end of the periods the values cover. */
  now: number
  refetch: () => void
}

type MetricLayer = { errors: Errors; session: Session | undefined }

/** The query a metric's value is cached under: below its resource's key, so a save to the resource reloads it. */
export function metricQuery(metric: AnyMetric, now: number, layer: MetricLayer) {
  const scope: SessionScope = sessionScope(layer.session)
  return {
    queryKey: [...metric.resource.queryKey, "metric", metric.id, now, scope],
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

/** Every tile of a dashboard the session may read, each metric loaded and cached on its own. */
export function useDashboard(source: Dashboard, read: UseDashboardOptions = {}): DashboardState {
  const layer = useDataLayer()
  const dashboard = useMemo(() => source.in(layer.locale), [source, layer.locale])
  const [mounted] = useState(() => Date.now())
  const now = read.now instanceof Date ? read.now.getTime() : (read.now ?? mounted)
  const tiles = dashboard.tiles({ session: layer.session })
  const results = useQueries({
    queries: tiles.map((tile) => ({ ...metricQuery(tile.metric, now, layer), enabled: read.enabled !== false })),
  })
  return {
    dashboard,
    tiles: tiles.map((tile, index) => {
      const result = results[index]
      return {
        ...tile,
        value: result?.data,
        isLoading: result?.isPending === true && read.enabled !== false,
        error: result?.error ? toServiceError(result.error) : undefined,
      }
    }),
    isLoading: read.enabled !== false && results.some((result) => result.isPending),
    now,
    refetch: () => {
      for (const result of results) void result.refetch()
    },
  }
}
