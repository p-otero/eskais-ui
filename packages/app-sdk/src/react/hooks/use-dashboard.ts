"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { Dashboard } from "../../metric/dashboard.ts"
import {
  createDashboardBinding,
  metricQuery,
  type DashboardBindingInputs,
  type DashboardTileState,
} from "../dashboard-controller.ts"
import { useDataLayer } from "../data-layer.tsx"

export { metricQuery, type DashboardTileState }

export type UseDashboardOptions = {
  /** The end of every period: the time it mounted by default. */
  now?: Date | number
  enabled?: boolean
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

/** Every tile of a dashboard the session may read, each metric loaded and cached on its own. */
export function useDashboard(source: Dashboard, read: UseDashboardOptions = {}): DashboardState {
  const layer = useDataLayer()
  const client = useQueryClient()
  const [mounted] = useState(() => Date.now())
  const now = read.now instanceof Date ? read.now.getTime() : (read.now ?? mounted)
  const enabled = read.enabled !== false
  const [binding] = useState(() =>
    createDashboardBinding(source, {
      client,
      now,
      enabled,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
      autoStart: false,
    }),
  )
  const inputs: DashboardBindingInputs = {
    source,
    now,
    enabled,
    session: layer.session,
    errors: layer.errors,
    locale: layer.locale,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      source,
      now,
      enabled,
      session: layer.session,
      errors: layer.errors,
      locale: layer.locale,
    })
  }, [binding, source, now, enabled, layer.session, layer.errors, layer.locale])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    refetch: binding.controller.refetch,
  }
}
