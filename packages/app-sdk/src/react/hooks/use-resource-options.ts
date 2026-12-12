"use client"

import { useQuery } from "@tanstack/react-query"
import { useMemo } from "react"

import { Operation } from "../../core/constants.ts"
import type { SortSpec } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { warnInDevelopment } from "../../navigation/shortcuts.ts"
import { listAll, listAllLimit, type ListAll, type ListAllOptions } from "../../resource/list-all.ts"
import type { Option, Resource } from "../../resource/resource-types.ts"
import { sessionScope } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { Errors } from "../../errors/define-errors.ts"
import { useDataLayer } from "../data-layer.tsx"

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
  /** @deprecated Use `limit`. */
  max?: number
  enabled?: boolean
}

export type ResourceOptionsState<T> = {
  options: readonly Option[]
  rows: readonly T[]
  /** More rows matched than `limit`: the options aren't all of them. */
  truncated: boolean
  isLoading: boolean
  error: ServiceError | undefined
  refetch(): void
}

const noRows: readonly never[] = []

type OptionsLayer = { errors: Errors; session: Session | undefined }

/**
 * The query `useResourceOptions` caches a resource's rows under, for `useQueries` or a server prefetch: blocks that
 * read several resources whole share its cache entries.
 */
export function resourceOptionsQuery<T, Id, F>(
  resource: Resource<T, Id, F>,
  read: ListAllOptions<F>,
  layer: OptionsLayer,
) {
  const limit = read.limit ?? read.max ?? listAllLimit
  const { search } = read
  const filter = resource.filterOf({ ...read.filter })
  const sort = read.sort ?? resource.defaultSort
  return {
    queryKey: [...resource.queryKey, "all", filter, search, sort, limit, sessionScope(layer.session)],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<ListAll<T>> => {
      const all = await layer.errors.run((context) => listAll(resource, context, { ...read, filter, sort, limit }), {
        operation: Operation.query,
        signal,
        session: layer.session,
      })
      if (all.truncated)
        warnInDevelopment(
          `useResourceOptions(${resource.key}) stopped at ${String(limit)} rows; narrow its filter or raise \`limit\`.`,
        )
      return all
    },
    retry: false,
    staleTime: resource.staleTime,
  }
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
  const result = useQuery({ ...resourceOptionsQuery(resource, read, layer), enabled: read.enabled !== false })
  const rows = result.data?.rows ?? noRows
  const { label, value } = read
  const options = useMemo(
    () =>
      rows.map((row) => ({
        value: value ? value(row) : resource.idKey(resource.idOf(row)),
        label: label ? label(row) : resource.title(row),
      })),
    [rows, label, value, resource],
  )
  const { refetch } = result
  return {
    options,
    rows,
    truncated: result.data?.truncated ?? false,
    isLoading: result.isPending && read.enabled !== false,
    error: result.error === null ? undefined : toServiceError(result.error),
    refetch: () => void refetch(),
  }
}
