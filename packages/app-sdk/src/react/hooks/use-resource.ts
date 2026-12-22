"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"

import type { Version } from "../../core/contracts.ts"
import type { ServiceError } from "../../core/errors.ts"
import type { WriteOptions } from "../../resource/resource-writer.ts"

export type { WriteOptions }
import type { RefreshPolicy, Resource } from "../../resource/resource.ts"
import type { ResourceInputs } from "../../resource/resource-types.ts"
import type { ResourceSummarized } from "../../resource/resource-summary.ts"
import type { View, ViewState } from "../../view/view.ts"
import { useDataLayer } from "../data-layer.tsx"
import { createResourceListBinding, type ResourceListBindingInputs, type TotalInfo } from "../list-controller.ts"
import { refreshOptions } from "../polling.ts"
import {
  createResourceBinding,
  type ResourceBindingInputs,
  type ResourceRefreshPolicy,
} from "../resource-controller.ts"
import { resourceMutations, type ResourceMutations } from "../resource-mutations.ts"
import type { UpdateOptions } from "../resource-update.ts"
import { dataLabelsOf } from "../../i18n/labels.ts"

export type { ResourceMutations, UpdateOptions }

export { refreshOptions, type TotalInfo }

export type ResourceListState<T, F, S = undefined> = {
  rows: T[]
  total: TotalInfo
  /** What the answer says over every row that matches, from the page the rows are of; typed by the resource's `summary.schema`. */
  summary: S | undefined
  state: ViewState<F>
  setState(patch: Partial<ViewState<F>>): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  refetch: () => void
  /**
   * Rows a background reload found and holds back, under `refresh.newRows: NewRows.hold`, and the rows
   * `refresh.newRowsCount` counts.
   */
  newRows: number
  /** The rows already shown keep their place. */
  showNewRows(): void
}

export type UseResourceListOptions<T, F, Id> = {
  view?: View<T, F, Id>
  filter?: Partial<F>
  enabled?: boolean
  refresh?: RefreshPolicy
}

export function useResourceList<T, Id, F, S = undefined>(
  resource: Resource<T, Id, F> & ResourceSummarized<S>,
  options: UseResourceListOptions<T, F, Id> = {},
): ResourceListState<T, F, S> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const enabled = options.enabled !== false
  const [binding] = useState(() =>
    createResourceListBinding(resource, {
      client,
      session: layer.session,
      errors: layer.errors,
      view: options.view,
      filter: options.filter,
      enabled,
      refresh: options.refresh,
      autoStart: false,
    }),
  )
  const inputs: ResourceListBindingInputs<T, Id, F, S> = {
    resource,
    session: layer.session,
    errors: layer.errors,
    view: options.view,
    filter: options.filter,
    enabled,
    refresh: options.refresh,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      session: layer.session,
      errors: layer.errors,
      view: options.view,
      filter: options.filter,
      enabled,
      refresh: options.refresh,
    })
  }, [binding, resource, layer.session, layer.errors, options.view, options.filter, enabled, options.refresh])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    setState: binding.controller.setState,
    refetch: binding.controller.refetch,
    showNewRows: binding.controller.showNewRows,
  }
}

export type ResourceState<T> = {
  row: T | undefined
  version: Version | undefined
  isLoading: boolean
  error: ServiceError | undefined
  refetch: () => void
}

export type UseResourceOptions = {
  paths?: readonly string[]
  /**
   * When the record reloads: on focus and on reconnect as the resource's `refresh` by default, and every `interval` ms
   * while the page is visible only when it's given here.
   */
  refresh?: ResourceRefreshPolicy
}

/**
 * With `paths`, the related records come with it, one request per relation through the cache, and the plain record
 * stays cached on its own.
 */
export function useResource<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id | undefined,
  options: UseResourceOptions = {},
): ResourceState<T> {
  const layer = useDataLayer()
  const client = useQueryClient()
  const [binding] = useState(() =>
    createResourceBinding(resource, id, {
      client,
      session: layer.session,
      errors: layer.errors,
      paths: options.paths,
      refresh: options.refresh,
      autoStart: false,
    }),
  )
  const inputs: ResourceBindingInputs<T, Id, F> = {
    resource,
    id,
    session: layer.session,
    errors: layer.errors,
    paths: options.paths,
    refresh: options.refresh,
  }
  useEffect(() => layer.scope.register(binding.controller), [layer.scope, binding])
  useEffect(() => {
    binding.sync({
      resource,
      id,
      session: layer.session,
      errors: layer.errors,
      paths: options.paths,
      refresh: options.refresh,
    })
  }, [binding, resource, id, layer.session, layer.errors, options.paths, options.refresh])
  useSyncExternalStore(binding.controller.subscribe, binding.controller.getState, binding.controller.getServerState)
  const snapshot = binding.snapshotFor(inputs)
  return {
    ...snapshot,
    refetch: binding.controller.refetch,
  }
}

export function useResourceMutations<T, Id, F, Create = Partial<T>, Update = Partial<T>>(
  resource: Resource<T, Id, F> & ResourceInputs<Create, Update>,
): ResourceMutations<T, Id, F, Create, Update> {
  const { session, errors, audit, locale } = useDataLayer()
  const labels = dataLabelsOf(locale)
  const client = useQueryClient()
  return useMemo(
    () => resourceMutations(resource, { client, session, errors, audit, labels }),
    [client, resource, session, errors, audit, labels],
  )
}
