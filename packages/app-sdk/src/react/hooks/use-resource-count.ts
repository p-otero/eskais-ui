"use client"

import { useQuery } from "@tanstack/react-query"

import { Operation } from "../../core/constants.ts"
import type { CountContext } from "../../core/contracts.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { isRecord, isString } from "../../core/guards.ts"
import { refreshPolicy, searchKey, type RefreshPolicy, type Resource } from "../../resource/resource.ts"
import { parentFilter } from "../../resource/scope.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { resourceCountKey, resourceSourceKey } from "../keys.ts"
import { politeRead } from "../polling.ts"
import { refreshOptions } from "./use-resource.ts"

export type UseResourceCountOptions<F = Record<string, unknown>> = {
  /**
   * `interval` polls every so many ms while the page is visible; a 429 waits for its `Retry-After`, keeping the last
   * count. No polling by default.
   */
  refresh?: Omit<RefreshPolicy, "newRows" | "newRowsCount"> | undefined
  /** @deprecated Use `refresh: { interval }`. */
  refetchInterval?: number | undefined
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

function searchOf(filter: object, search: string | undefined) {
  const { [searchKey]: inFilter, ...rest } = isRecord(filter) ? filter : {}
  const given = search ?? (isString(inFilter) ? inFilter : undefined)
  return { rest, search: given === "" ? undefined : given }
}

export type ResourceCountState = {
  count: number | undefined
  error: ServiceError | undefined
  isFetching: boolean
  refetch(): void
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
  const { session, errors } = useDataLayer()
  const scope = sessionScope(session)
  const own = options.read
  const { rest, search } = searchOf(filter, options.search)
  const full = resource.filterOf(rest)
  const shown = search === undefined ? rest : { ...rest, [searchKey]: search }
  const queryKey = own
    ? [...resourceCountKey(resource, shown, scope), own.key]
    : resource.service.count
      ? [...resourceSourceKey(resource, parentFilter(resource), [], scope), "total", shown]
      : resourceCountKey(resource, shown, scope)
  const policy = refreshPolicy(resource, options.refresh)
  const interval = options.refresh?.interval ?? options.refetchInterval ?? false
  const result = useQuery<number>({
    queryKey,
    queryFn: (context) =>
      politeRead(context, () =>
        errors.run(
          async (call) => {
            if (own) return own.count(full, { ...call, search })
            if (resource.service.count) return resource.service.count(full, { ...call, search })
            const page = await resource.service.list(
              { filter: full, search, sort: [], size: 1, position: { page: 1 } },
              call,
            )
            return page.total ?? page.items.length
          },
          { operation: Operation.query, signal: context.signal, session },
        ),
      ),
    retry: false,
    enabled: options.enabled !== false,
    refetchIntervalInBackground: options.refetchIntervalInBackground === true,
    ...refreshOptions({ ...policy, interval }),
  })
  const { refetch } = result
  return {
    count: result.data,
    error: result.error === null ? undefined : toServiceError(result.error),
    isFetching: result.isFetching,
    refetch: () => void refetch(),
  }
}
