"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { SortSpec } from "../../core/contracts.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { Option, Resource } from "../../resource/resource-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import {
  createResourceOptionsBinding,
  resourceOptionsQuery,
  type ResourceOptionsBindingInputs,
} from "../options-controller.ts"

export { resourceOptionsQuery }

export type UseResourceOptionsOptions<T, F> = {
  filter?: Partial<F>
  /** Default the resource's `title`. */
  label?: (row: T) => string
  /** Default the row's id, as text. */
  value?: (row: T) => string
  /** Default the resource's `defaultSort`. */
  sort?: readonly SortSpec[]
  /** The most rows it reads; past it, `truncated` is true and development builds warn. Default `listAllLimit`. */
  limit?: number
  enabled?: boolean
}

export type ResourceOptionsState<T> = {
  options: readonly Option[]
  rows: readonly T[]
  /** More rows matched than `limit`: the options aren't all of them. */
  truncated: boolean
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
}

/**
 * Every row of a small resource as `{ value, label }` options, for a native select, a radio group or a filter's
 * choices: all its pages, cached per filter and session for the resource's `staleTime`.
 */
export function useResourceOptions<T, Id, F>(
  resource: Resource<T, Id, F>,
  read: UseResourceOptionsOptions<T, F> = {},
): ResourceOptionsState<T> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = read.enabled !== false
  const [binding] = useState(() =>
    createResourceOptionsBinding(resource, {
      client,
      filter: read.filter,
      sort: read.sort,
      limit: read.limit,
      enabled,
      session: layer.session,
      errors: layer.errors,
      autoStart: false,
    }),
  )
  const inputs: ResourceOptionsBindingInputs<T, Id, F> = {
    resource,
    filter: read.filter,
    label: undefined,
    value: undefined,
    sort: read.sort,
    limit: read.limit,
    enabled,
    session: layer.session,
    errors: layer.errors,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      filter: read.filter,
      label: undefined,
      value: undefined,
      sort: read.sort,
      limit: read.limit,
      enabled,
      session: layer.session,
      errors: layer.errors,
    })
  }, [binding, resource, read.filter, read.sort, read.limit, enabled, layer.session, layer.errors])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  const { label, value } = read
  const options = useMemo(
    () =>
      label === undefined && value === undefined
        ? snapshot.options
        : snapshot.rows.map((row) => ({
            value: value ? value(row) : resource.idKey(resource.idOf(row)),
            label: label ? label(row) : resource.title(row),
          })),
    [snapshot.options, snapshot.rows, label, value, resource],
  )
  return {
    options,
    rows: snapshot.rows,
    truncated: snapshot.truncated,
    isLoading: snapshot.isLoading,
    error: snapshot.error,
    refetch: binding.controller.refetch,
  }
}
