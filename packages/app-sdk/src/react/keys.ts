import type { QueryKey } from "@tanstack/react-query"

import type { Query, SortSpec } from "../core/contracts.ts"
import { isBoolean, isRecord, isString } from "../core/guards.ts"
import { includeOf } from "../resource/relations.ts"
import { queryRoot, searchKey, type Resource } from "../resource/resource.ts"
import { parentFilter } from "../resource/scope.ts"
import { actorsOf } from "../session/actor.ts"
import { sessionScope, type SessionScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import type { View } from "../view/view.ts"

// Security: an agent's reads are keyed by its actors, so they never answer for its person, nor the other way round.
const actingScope = (session: Session | undefined): readonly unknown[] => [
  sessionScope(session),
  actorsOf(session).map((actor) => `${actor.kind}:${actor.id}`),
]

/** Every read of an approval source, in any session's scope: a prefix to invalidate them. */
export const approvalsKey = (source: { readonly id: string } | undefined): QueryKey => [
  queryRoot,
  "approvals",
  source?.id ?? null,
]

/** The same for an audit log. */
export const auditKey = (audit: { readonly id: string } | undefined): QueryKey => [
  queryRoot,
  "audit",
  audit?.id ?? null,
]

/** One call's preview, as `session` would run it. */
export const previewKey = (action: string, call: string, session: Session | undefined): QueryKey => [
  queryRoot,
  "preview",
  action,
  ...actingScope(session),
  call,
]

/** The key `server-data` gives a page, so a `ServerDataTable` over `resource.source` shares the cached page. */
export function resourcePageKey<F>(resource: { queryKey: readonly unknown[] }, query: Query<F>): QueryKey {
  const filter = { ...query.filter, ...(query.search === undefined ? {} : { [searchKey]: query.search }) }
  return [...resource.queryKey, "page", filter, query.sort, query.position, query.size]
}

/** The key a `PageSource` page is cached under, as `server-data`'s `pageKey` writes it. */
export function sourcePageKey(
  source: { key: readonly unknown[] },
  request: { filter: unknown; sort: unknown; position: unknown; size: number },
): QueryKey {
  return [...source.key, "page", request.filter, request.sort, request.position, request.size]
}

/** The session's scope is part of it, so another user's feed never starts from these rows. */
export function resourceFeedKey<F>(
  resource: { queryKey: readonly unknown[] },
  scope: SessionScope,
  query: { filter: F; search?: string | undefined; sort: readonly SortSpec[]; size: number },
): QueryKey {
  const filter = { ...query.filter, ...(query.search === undefined ? {} : { [searchKey]: query.search }) }
  return [...resource.queryKey, "feed", scope, filter, query.sort, query.size]
}

/** One record's revisions in the session's scope; under the resource's key, so a save invalidates them too. */
export function resourceHistoryKey(
  resource: { queryKey: readonly unknown[] },
  id: string,
  scope: SessionScope,
  size: number,
): QueryKey {
  return [...resource.queryKey, "history", id, scope, size]
}

/** One record's conversation in the session's scope; under the resource's key, so a save refreshes it too. */
export function threadKey(
  resource: { queryKey: readonly unknown[] },
  thread: string,
  id: string,
  scope: SessionScope,
  size: number,
): QueryKey {
  return [...resource.queryKey, "thread", thread, id, scope, size]
}

const signedOut = sessionScope(undefined)

/** Every cached copy of one record, in any session's scope: a prefix to invalidate or update them all. */
export function resourceRecordKey(resource: { queryKey: readonly unknown[] }, id: string): QueryKey {
  return [...resource.queryKey, "detail", id]
}

/** `scope` is the session's (`sessionScope`); without it, the signed-out one. */
export function resourceDetailKey(
  resource: { queryKey: readonly unknown[] },
  id: string,
  scope: SessionScope = signedOut,
): QueryKey {
  return [...resourceRecordKey(resource, id), scope]
}

export function resourceDetailWithKey(
  resource: { queryKey: readonly unknown[] },
  id: string,
  include: readonly string[],
  scope: SessionScope = signedOut,
): QueryKey {
  const plain = resourceDetailKey(resource, id, scope)
  return include.length === 0 ? plain : [...plain, "with", include]
}

export function resourceCountKey(
  resource: { queryKey: readonly unknown[] },
  filter: unknown,
  scope: SessionScope = signedOut,
): QueryKey {
  return [...resource.queryKey, "count", filter, scope]
}

/** Its own cache entries, apart from the unfiltered source's, in the session's `scope`. */
export function resourceSourceKey(
  resource: { queryKey: readonly unknown[] },
  fixed: object,
  include: readonly string[] = [],
  scope: SessionScope = signedOut,
): QueryKey {
  const key = JSON.stringify(fixed)
  const base = Object.keys(fixed).length > 0 && key !== "{}" ? [...resource.queryKey, "fixed", key] : resource.queryKey
  return include.length === 0 ? [...base, scope] : [...base, "with", include.toSorted().join(","), scope]
}

const activeScopes = new WeakMap<object, SessionScope>()

/** The `DataLayer` records the scope its session reads in, once its children use it. */
export function setActiveScope(client: object, scope: SessionScope): void {
  activeScopes.set(client, scope)
}

/**
 * Whether `scope` is no longer the one the client's `DataLayer` reads in: a write that comes back from a request the
 * previous user or tenant started is dropped rather than shown in this one.
 */
export function isStaleScope(client: object, scope: SessionScope): boolean {
  const active = activeScopes.get(client)
  return active !== undefined && (active[0] !== scope[0] || active[1] !== scope[1])
}

/** Whether a query key belongs to the session `scope`: it holds that scope as one of its parts. */
export function inSessionScope(key: readonly unknown[], scope: SessionScope): boolean {
  return key.some(
    (part) =>
      Array.isArray(part) && part.length === scope.length && part.every((value, index) => value === scope[index]),
  )
}

export function shownPaths(
  resource: { columns(): readonly { key: string; hidden: boolean; relation?: { key: string } }[] },
  except?: string,
) {
  return resource
    .columns()
    .filter(
      (column) =>
        !column.hidden && (except === undefined || (column.key !== except && column.relation?.key !== except)),
    )
    .map((column) => column.key)
}

function isFilterValue(value: unknown) {
  return isString(value) || isBoolean(value) || Array.isArray(value) || isRecord(value)
}

export type ResourceTableQuery<F> = {
  page: QueryKey
  /** `undefined` when the service doesn't count apart. */
  total: QueryKey | undefined
  query: Query<F>
}

/** The keys `ResourceTable` caches its first queries under, so a server can fetch them first (`HydrationBoundary`). */
export function resourceTableQuery<T, Id, F>(
  resource: Resource<T, Id, F>,
  view: View<T, F, Id>,
  filter: Partial<F> = {},
  paths: readonly string[] = [],
  scope: SessionScope = signedOut,
): ResourceTableQuery<F> {
  const include = includeOf(resource.relations, paths)
  const state = view.getState()
  const viewScope = view.scopes.find((entry) => entry.id === state.scope)?.filter
  const fixed = { ...parentFilter(resource), ...view.options.baseFilter, ...viewScope, ...filter }
  const values = Object.fromEntries(Object.entries(state.filter).filter(([, value]) => isFilterValue(value)))
  const shown = state.search === "" ? values : { ...values, [searchKey]: state.search }
  const source = resourceSourceKey(resource, fixed, include, scope)
  const position = { page: state.page }
  return {
    page: [...source, "page", shown, state.sort, position, state.size],
    total: resource.service.count ? [...source, "total", shown] : undefined,
    query: {
      filter: resource.filterOf({ ...values, ...fixed }),
      search: state.search === "" ? undefined : state.search,
      sort: state.sort,
      size: state.size,
      position,
      ...(include.length > 0 ? { include } : {}),
    },
  }
}
