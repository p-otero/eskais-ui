import { hashKey, type QueryClient, type QueryKey } from "@tanstack/query-core"

import { isQueryKey, type Invalidated } from "../action/action-options.ts"
import { assumeType } from "../core/assume.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import type { Page } from "../core/contracts.ts"
import { isRecord } from "../core/guards.ts"
import { tookTheCall } from "../core/decision.ts"
import { toServiceError } from "../core/errors.ts"
import { isServerRefusal } from "../core/server-refusal.ts"
import { withoutStaleRelations } from "../resource/relation-support.ts"
import type { Resource } from "../resource/resource.ts"
import { dependentsOf } from "../resource/dependents.ts"
import type { SessionScope } from "../session/scope.ts"
import { isStaleScope, resourceDetailKey, resourceRecordKey } from "./keys.ts"
import { markOwnChange } from "./new-rows.ts"

/**
 * Also refreshes the resources that show its records through a relation. `except` are reads left as they are: the
 * copies a write has just put there.
 */
export function invalidateResource(
  client: QueryClient,
  resource: { key?: string; queryKey: readonly unknown[] },
  { except = [] }: { except?: readonly QueryKey[] } = {},
) {
  const kept = new Set(except.map((queryKey) => hashKey(queryKey)))
  const others = kept.size === 0 ? {} : { predicate: (query: { queryHash: string }) => !kept.has(query.queryHash) }
  const dependents = resource.key === undefined ? [] : dependentsOf({ key: resource.key })
  for (const changed of [resource.key, ...dependents.map((entry) => entry.resource.key)])
    if (changed !== undefined) markOwnChange(client, changed)
  return Promise.all([
    client.invalidateQueries({ queryKey: resource.queryKey, ...others }),
    ...dependents.map((entry) => client.invalidateQueries({ queryKey: entry.resource.queryKey })),
  ]).then(() => undefined)
}

/**
 * By default it's this browser's change, so the next reloads show every row; `{ own: false }` leaves held lists
 * holding. The cached copies are updated; with the session's `scope`, the record is cached in it too.
 */
/** Refreshes one of an action's `invalidates`: a resource (all but `except`'s keys), or a query key. */
export const refresh = (
  client: QueryClient,
  entry: Invalidated,
  options?: { except?: readonly (readonly unknown[])[] },
) => (isQueryKey(entry) ? client.invalidateQueries({ queryKey: entry }) : invalidateResource(client, entry, options))

/** Refreshes the action's resource, the resources showing it, and its `invalidates`: resources and query keys. */
export async function invalidateAfter(client: QueryClient, action: { refreshes(): readonly Invalidated[] }) {
  await Promise.all(action.refreshes().map((entry) => refresh(client, entry)))
}

/** A 202, the server's 403 or a 409 says the screen's rows may be out of date, as a success does. */
export async function refreshAfterAnswer(
  client: QueryClient,
  action: { refreshes(): readonly Invalidated[] },
  failure: unknown,
) {
  const answered =
    tookTheCall(failure) || isServerRefusal(failure) || toServiceError(failure).kind === ServiceErrorKind.conflict
  if (answered) await invalidateAfter(client, action)
}

export function writeRow<T, Id, F>(
  client: QueryClient,
  resource: Resource<T, Id, F>,
  row: T,
  {
    own = true,
    scope,
    from = scope,
  }: {
    own?: boolean
    /** Also caches the row as this scope's copy of its record. */
    scope?: SessionScope | undefined
    /** The scope the row was read in (`scope` by default): dropped once the `DataLayer` reads in another. */
    from?: SessionScope | undefined
  } = {},
) {
  if (from !== undefined && isStaleScope(client, from)) return
  const id = resource.idKey(resource.idOf(row))
  if (own) markOwnChange(client, resource.key)
  const merged = (old: unknown) =>
    isRecord(old) && isRecord(row) ? withoutStaleRelations(resource.relations, old, { ...old, ...row }) : row
  if (scope !== undefined) client.setQueryData(resourceDetailKey(resource, id, scope), row)
  const plain = resourceDetailKey(resource, id).length
  for (const [queryKey, old] of client.getQueriesData<unknown>({ queryKey: resourceRecordKey(resource, id) }))
    if (old !== undefined) client.setQueryData(queryKey, queryKey.length === plain ? row : merged(old))
  client.setQueriesData<unknown>({ queryKey: resource.queryKey }, (data: unknown) => {
    if (!isRecord(data) || !Array.isArray(data.items)) return data
    const items: readonly unknown[] = data.items
    return {
      ...data,
      // Workaround: a cached page of this resource holds its rows; `idOf` reads the id the same way from any of them.
      items: items.map((item) =>
        isRecord(item) && resource.idKey(resource.idOf(assumeType<T>(item))) === id ? merged(item) : item,
      ),
    }
  })
  for (const { resource: dependent, relation } of dependentsOf(resource)) {
    client.setQueriesData<Page<unknown>>({ queryKey: dependent.queryKey }, (page) => {
      if (!page || !isRecord(page) || !Array.isArray(page.items)) return page
      return { ...page, items: page.items.map((item) => withRelated(item, relation, id, row)) }
    })
  }
}

function withRelated(item: unknown, relation: string, id: string, row: unknown): unknown {
  if (!isRecord(item)) return item
  const shown = item[relation]
  const sameId = (entry: unknown) => isRecord(entry) && String(entry.id) === id
  if (Array.isArray(shown)) {
    const list: readonly unknown[] = shown
    return list.some(sameId) ? { ...item, [relation]: list.map((entry) => (sameId(entry) ? row : entry)) } : item
  }
  return sameId(shown) ? { ...item, [relation]: row } : item
}
