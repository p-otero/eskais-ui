"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { ServiceError } from "../../core/errors.ts"
import type { Decision } from "../../core/decision.ts"
import type { HistoryEntry } from "../../history/history.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createResourceHistoryBinding, type ResourceHistoryBindingInputs } from "../history-controller.ts"
import { historyLabelsOf } from "../../i18n/history-messages.ts"

export type UseResourceHistoryOptions<T> = {
  /** The record, for permission rules that read it. */
  row?: T | undefined
  /** Revisions per read. Default 20. */
  size?: number
  enabled?: boolean
}

export type ResourceHistoryState<T> = {
  /** Newest first, each with its changes. */
  entries: HistoryEntry<T>[]
  /** `check(ResourceAction.history, row)`, its reason in the `DataLayer`'s locale; nothing is read while refused. */
  decision: Decision
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * A record's revisions, newest first, read page by page from `audit.history` once the session may see them. Changes
 * come from the backend, or from two consecutive snapshots.
 */
export function useResourceHistory<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  options: UseResourceHistoryOptions<T> = {},
): ResourceHistoryState<T> {
  const layer = useDataLayer()
  const labels = historyLabelsOf(layer.locale)
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createResourceHistoryBinding(resource, id, {
      client,
      row: options.row,
      size: options.size,
      enabled,
      session: layer.session,
      errors: layer.errors,
      labels,
      autoStart: false,
    }),
  )
  const inputs: ResourceHistoryBindingInputs<T, Id, F> = {
    resource,
    id,
    row: options.row,
    size: options.size,
    enabled,
    session: layer.session,
    errors: layer.errors,
    labels,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      id,
      row: options.row,
      size: options.size,
      enabled,
      session: layer.session,
      errors: layer.errors,
      labels,
    })
  }, [binding, resource, id, options.row, options.size, enabled, layer.session, layer.errors, labels])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    loadMore: binding.controller.loadMore,
    refetch: binding.controller.refetch,
  }
}
