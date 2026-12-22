"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { SortSpec } from "../../core/contracts.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { ResourceSummarized } from "../../resource/resource-summary.ts"
import type { RefreshPolicy, Resource } from "../../resource/resource-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createResourceFeedBinding, type ResourceFeedBindingInputs } from "../feed-controller.ts"

export type UseResourceFeedOptions<F> = {
  filter?: Partial<F>
  search?: string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** Default 25. */
  size?: number
  enabled?: boolean
  refresh?: RefreshPolicy
}

export type ResourceFeedState<T, S = undefined> = {
  /** Every page read so far, each row once. */
  rows: T[]
  /** The first page's, the one a poll reads again. */
  summary: S | undefined
  hasMore: boolean
  /** Does nothing while a page is loading or when there's none. */
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  isLoadingMore: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * Reads by cursor when the service does, by page number otherwise, each row once. The session's organization and
 * user are part of its query key.
 */
export function useResourceFeed<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: UseResourceFeedOptions<F> = {},
): ResourceFeedState<T, S> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createResourceFeedBinding(resource, {
      client,
      filter: options.filter,
      search: options.search,
      sort: options.sort,
      size: options.size,
      enabled,
      refresh: options.refresh,
      session: layer.session,
      errors: layer.errors,
      autoStart: false,
    }),
  )
  const inputs: ResourceFeedBindingInputs<T, Id, F, S> = {
    resource,
    filter: options.filter,
    search: options.search,
    sort: options.sort,
    size: options.size,
    enabled,
    refresh: options.refresh,
    session: layer.session,
    errors: layer.errors,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      filter: options.filter,
      search: options.search,
      sort: options.sort,
      size: options.size,
      enabled,
      refresh: options.refresh,
      session: layer.session,
      errors: layer.errors,
    })
  }, [
    binding,
    resource,
    options.filter,
    options.search,
    options.sort,
    options.size,
    enabled,
    options.refresh,
    layer.session,
    layer.errors,
  ])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    loadMore: binding.controller.loadMore,
    refetch: binding.controller.refetch,
  }
}
