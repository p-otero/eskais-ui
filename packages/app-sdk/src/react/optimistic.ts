import type { QueryClient, QueryKey } from "@tanstack/react-query"

import { isRecord } from "../core/guards.ts"

export type CacheSnapshot = readonly (readonly [QueryKey, unknown])[]

type Rows<T, Id> = { readonly queryKey: readonly unknown[]; idOf(row: T): Id; idKey(id: Id): string }

function isCachedRow<T>(value: unknown): value is T {
  return isRecord(value)
}

function changed<T, Id>(
  resource: Rows<T, Id>,
  ids: ReadonlySet<string>,
  change: (row: T) => T,
  data: unknown,
): unknown {
  if (Array.isArray(data)) {
    const list: readonly unknown[] = data
    return list.map((entry) => changed(resource, ids, change, entry))
  }
  if (!isCachedRow<T>(data) || !isRecord(data)) return data
  if (Array.isArray(data.items)) return { ...data, items: changed(resource, ids, change, data.items) }
  if (Array.isArray(data.pages)) return { ...data, pages: changed(resource, ids, change, data.pages) }
  return ids.has(resource.idKey(resource.idOf(data))) ? change(data) : data
}

/**
 * Changes every cached copy of the rows with `ids` (pages, feeds, records) after stopping reloads in flight. Resolves
 * with what the cache held, for `restoreCache`.
 */
export async function changeCachedRows<T, Id>(
  client: QueryClient,
  resource: Rows<T, Id>,
  ids: Iterable<string>,
  change: (row: T) => T,
): Promise<CacheSnapshot> {
  const wanted = new Set(ids)
  if (wanted.size === 0) return []
  await client.cancelQueries({ queryKey: resource.queryKey })
  const snapshot: CacheSnapshot = client.getQueriesData({ queryKey: resource.queryKey })
  client.setQueriesData<unknown>({ queryKey: resource.queryKey }, (data: unknown) =>
    data === undefined ? data : changed(resource, wanted, change, data),
  )
  return snapshot
}

export function restoreCache(client: QueryClient, snapshot: CacheSnapshot) {
  for (const [queryKey, data] of snapshot) client.setQueryData(queryKey, data)
}
