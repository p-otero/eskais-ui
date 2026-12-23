import { replaceEqualDeep, type QueryClient } from "@tanstack/query-core"

import { isRecord } from "../core/guards.ts"
import type { Relations } from "../resource/relations.ts"
import { withoutStaleRelations } from "../resource/relation-support.ts"

type Change = { readonly id: string; readonly shown: unknown; readonly before: unknown }

export type CacheSnapshot = {
  readonly queryKey: readonly unknown[]
  /** Each copy the change wrote, with the row it replaced. */
  readonly changes: readonly Change[]
  idOf(row: unknown): string | undefined
}

type Rows<T, Id> = {
  readonly queryKey: readonly unknown[]
  readonly relations?: Relations
  idOf(row: T): Id
  idKey(id: Id): string
}

function isCachedRow<T>(value: unknown): value is T {
  return isRecord(value)
}

function sameList(next: readonly unknown[], list: readonly unknown[]) {
  return next.every((entry, index) => entry === list[index])
}

// Perf: `data` itself when no row in it changed, so TanStack leaves that query alone.
function mapRows(data: unknown, row: (value: Record<string, unknown>) => unknown): unknown {
  if (Array.isArray(data)) {
    const list: readonly unknown[] = data
    const next = list.map((entry) => mapRows(entry, row))
    return sameList(next, list) ? data : next
  }
  if (!isRecord(data)) return data
  for (const field of ["items", "pages"] as const) {
    const nested = data[field]
    if (!Array.isArray(nested)) continue
    const next = mapRows(nested, row)
    return next === nested ? data : { ...data, [field]: next }
  }
  return row(data)
}

/** The cached copies of the rows with `ids` whose query `reads` accepts, one for each id found. */
export function cachedRows<T, Id>(
  client: QueryClient,
  resource: Rows<T, Id>,
  ids: Iterable<string>,
  reads: (queryKey: readonly unknown[]) => boolean,
): T[] {
  const wanted = new Set(ids)
  const found = new Map<string, T>()
  if (wanted.size === 0) return []
  const queries = client.getQueriesData<unknown>({
    queryKey: resource.queryKey,
    predicate: (query) => reads(query.queryKey),
  })
  for (const [, data] of queries) {
    if (found.size === wanted.size) break
    mapRows(data, (row) => {
      if (!isCachedRow<T>(row)) return row
      const id = resource.idKey(resource.idOf(row))
      if (wanted.has(id) && !found.has(id)) found.set(id, row)
      return row
    })
  }
  return [...found.values()]
}

/**
 * Changes every cached copy of the rows with `ids` (pages, feeds, records) after stopping reloads in flight. Resolves
 * with what it changed, for `restoreCache`.
 */
export async function changeCachedRows<T, Id>(
  client: QueryClient,
  resource: Rows<T, Id>,
  ids: Iterable<string>,
  change: (row: T) => T,
): Promise<CacheSnapshot> {
  const wanted = new Set(ids)
  const changes: Change[] = []
  const idOf = (row: unknown) => (isCachedRow<T>(row) ? resource.idKey(resource.idOf(row)) : undefined)
  const snapshot = { queryKey: resource.queryKey, changes, idOf }
  if (wanted.size === 0) return snapshot
  await client.cancelQueries({ queryKey: resource.queryKey })
  client.setQueriesData<unknown>({ queryKey: resource.queryKey }, (data: unknown) => {
    const next = mapRows(data, (row) => {
      if (!isCachedRow<T>(row)) return row
      const id = resource.idKey(resource.idOf(row))
      if (!wanted.has(id)) return row
      const shown = withoutStaleRelations(resource.relations ?? {}, row, change(row))
      if (shown !== row) changes.push({ id, shown, before: row })
      return shown
    })
    return next === data ? undefined : next
  })
  return snapshot
}

// Perf: TanStack's structural sharing keeps a deep-equal object's identity, so equality is the cheap test it uses.
const sameRow = (row: unknown, other: unknown) => replaceEqualDeep(row, other) === row

/**
 * Puts back the rows a change wrote that still show it, leaving every other row and any newer read as they are, then
 * reloads the resource: a reload the change stopped runs again.
 */
export function restoreCache(client: QueryClient, snapshot: CacheSnapshot | undefined) {
  if (snapshot === undefined) return
  const { changes, idOf } = snapshot
  if (changes.length > 0)
    client.setQueriesData<unknown>({ queryKey: snapshot.queryKey }, (data: unknown) => {
      const next = mapRows(data, (row) => {
        const id = idOf(row)
        if (id === undefined) return row
        return changes.find((entry) => entry.id === id && sameRow(row, entry.shown))?.before ?? row
      })
      return next === data ? undefined : next
    })
  void client.invalidateQueries({ queryKey: snapshot.queryKey })
}
