"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { notifyManager, type QueryKey } from "@tanstack/query-core"
import { useCallback, useSyncExternalStore } from "react"

import { Operation } from "../../core/constants.ts"
import { isString } from "../../core/guards.ts"
import { isMessageRef, lookup, messageText, resolveText } from "../../i18n/locale.ts"
import { resourcePlace } from "../../resource/resource-place.ts"
import type { NewRowsCount } from "../../resource/resource-types.ts"
import { useDataLayer } from "../data-layer.tsx"
import { markOwnChange } from "../new-rows.ts"
import { politeInterval, politeRead } from "../polling.ts"

const defaultInterval = 30_000

export type UseNewRowsCountOptions = {
  /** The count to poll; without one, `count` stays 0. */
  source: NewRowsCount | undefined
  /** The filter of the page the list shows. */
  filter: unknown
  search?: string | undefined
  /** The list's own polling, the count's when it has no `interval`. */
  interval?: number | false | undefined
}

export type NewRowsCountState = {
  /** Rows newer than the page the list shows, as the count's request says. */
  count: number
  /** The count's own `label` for a number of new rows; `undefined` without one, for the catalog's `newRows`. */
  label: (count: number) => string | undefined
  /** Reads the page again and shows every row, which starts the count over. */
  show: () => void
}

/**
 * Polls a resource's `refresh.newRowsCount` for the rows newer than the page cached under `pageKey`, while the page is
 * visible. The first read waits one interval; a rate-limited answer keeps the last count until its `Retry-After`.
 */
export function useNewRowsCount(
  resource: { readonly key: string },
  pageKey: QueryKey,
  { source, filter, search, interval }: UseNewRowsCountOptions,
): NewRowsCountState {
  const client = useQueryClient()
  const { errors, session, locale } = useDataLayer()
  // Workaround: another component's first render adds its query to the cache, and a listener called then would set this
  // one's state while that one renders; `batchCalls` waits for it, as TanStack Query's own hooks do.
  const subscribe = useCallback(
    (listener: () => void) => client.getQueryCache().subscribe(notifyManager.batchCalls(listener)),
    [client],
  )
  const readAt = () => client.getQueryState(pageKey)?.dataUpdatedAt ?? 0
  const since = useSyncExternalStore(subscribe, readAt, readAt)
  const every = source?.interval ?? (interval === undefined || interval === false ? defaultInterval : interval)
  const result = useQuery<number>({
    queryKey: [...pageKey, "newRowsCount", source?.key ?? "", since],
    queryFn: (context) =>
      politeRead(context, () =>
        errors.run((call) => source?.count({ ...call, since: new Date(since), filter, search }) ?? Promise.resolve(0), {
          operation: Operation.query,
          signal: context.signal,
          session,
        }),
      ),
    enabled: source !== undefined && since > 0,
    // Perf: no request as the list reads its page; the first count comes one interval later.
    initialData: 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: politeInterval(every),
    refetchIntervalInBackground: false,
  })
  const count = source === undefined ? 0 : result.data
  const own = source?.label
  return {
    count,
    label: (shown) =>
      own === undefined
        ? undefined
        : isMessageRef(own)
          ? messageText(own, locale, { count: shown })
          : ((isString(own)
              ? lookup(locale, resourcePlace(resource.key).key("newRows"), { count: shown })
              : undefined) ?? resolveText(own, locale)),
    show: () => {
      markOwnChange(client, resource.key)
      void client.refetchQueries({ queryKey: pageKey, exact: true })
    },
  }
}
