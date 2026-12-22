"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState, useSyncExternalStore } from "react"

import type { CountContext } from "../../core/contracts.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { RefreshPolicy, Resource } from "../../resource/resource.ts"
import { createResourceCountBinding, type ResourceCountBindingInputs } from "../count-controller.ts"
import { useDataLayer } from "../data-layer.tsx"

export type UseResourceCountOptions<F = Record<string, unknown>> = {
  /**
   * `interval` polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last
   * count. No polling by default.
   */
  refresh?: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  /** Polls while the page is hidden too. Default false. */
  refetchIntervalInBackground?: boolean | undefined
  enabled?: boolean | undefined
  /** Counts what a list searching for it shows; a `q` in `filter` is the search too. */
  search?: string | undefined
  /**
   * A count of its own, kept apart from the table's total: a "new since" endpoint the list's filter never carries.
   * `key` names it in the cache.
   */
  read?: { key: string; count: (filter: F, context: CountContext) => Promise<number> } | undefined
}

export type ResourceCountState = {
  count: number | undefined
  error: ServiceError | undefined
  isFetching: boolean
  refetch: () => void
}

/**
 * How many records match `filter` and `search`: the service's `count`, else one row of `list` and its `total`. With
 * the service's `count` it shares the request of a `ResourceTable` showing the same filter, whose total it is. Polled
 * with `refresh.interval`, it backs a "3 new tickets" notice: a rate-limited poll keeps the last count and waits as
 * long as the server says before it asks again; a `read` of its own keeps that count apart from the table's total.
 */
export function useResourceCount<T, Id, F>(
  resource: Resource<T, Id, F>,
  filter: Partial<F>,
  options: UseResourceCountOptions<F> = {},
): ResourceCountState {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const bg = options.refetchIntervalInBackground === true
  const [binding] = useState(() =>
    createResourceCountBinding(resource, filter, {
      client,
      refresh: options.refresh,
      refetchIntervalInBackground: bg,
      enabled,
      search: options.search,
      read: options.read,
      session: layer.session,
      errors: layer.errors,
      autoStart: false,
    }),
  )
  const inputs: ResourceCountBindingInputs<T, Id, F> = {
    resource,
    filter,
    refresh: options.refresh,
    refetchIntervalInBackground: bg,
    enabled,
    search: options.search,
    read: options.read,
    session: layer.session,
    errors: layer.errors,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      filter,
      refresh: options.refresh,
      refetchIntervalInBackground: bg,
      enabled,
      search: options.search,
      read: options.read,
      session: layer.session,
      errors: layer.errors,
    })
  }, [
    binding,
    resource,
    filter,
    options.refresh,
    bg,
    enabled,
    options.search,
    options.read,
    layer.session,
    layer.errors,
  ])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    refetch: binding.controller.refetch,
  }
}
