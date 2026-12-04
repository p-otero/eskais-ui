"use client"

import { useQueryClient, type QueryKey } from "@tanstack/react-query"
import { useCallback, useMemo, useSyncExternalStore } from "react"

import type { NewRows } from "../../core/constants.ts"
import type { PageSourceLike } from "../../core/contracts.ts"
import { sourcePageKey } from "../keys.ts"
import { applyNewRows, heldRead, newRowsOf, subscribeNewRows } from "../new-rows.ts"

type Identified<T, Id> = { readonly key: string; idOf(row: T): Id; idKey(id: Id): string }

/**
 * A resource's `PageSource` whose reloads don't move the rows on screen: rows that changed update in place, and rows
 * the list didn't show wait for `useNewRows(key).apply()`. The key stays the source's, so the cache is shared.
 */
export function useHeldSource<T, Id, F, Source extends PageSourceLike<T, F>>(
  resource: Identified<T, Id>,
  source: Source,
  newRows: NewRows,
): Source {
  const client = useQueryClient()
  return useMemo(
    () => ({
      ...source,
      fetchPage: (request: Parameters<Source["fetchPage"]>[0], context: { signal: AbortSignal }) =>
        heldRead(client, resource, sourcePageKey(source, request), newRows, () => source.fetchPage(request, context)),
    }),
    [client, resource, source, newRows],
  )
}

export type NewRowsState = {
  /** Rows a reload found that the list holds back. */
  count: number
  /** Shows them, in the order the reload read. Selection and scroll stay. */
  apply(): void
}

/** The rows held back for a page query (`sourcePageKey` or `resourcePageKey`). */
export function useNewRows(queryKey: QueryKey): NewRowsState {
  const client = useQueryClient()
  const subscribe = useCallback((listener: () => void) => subscribeNewRows(client, listener), [client])
  const read = () => newRowsOf(client, queryKey)
  const count = useSyncExternalStore(subscribe, read, read)
  return { count, apply: () => void applyNewRows(client, queryKey) }
}
