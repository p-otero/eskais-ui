import type { QueryKey } from "@tanstack/react-query"

import type { Query, SortSpec } from "../core/contracts.ts"
import { isBoolean, isRecord, isString } from "../core/guards.ts"
import { includeOf } from "../resource/relations.ts"
import { searchKey, type Resource } from "../resource/resource.ts"
import type { SessionScope } from "../session/scope.ts"
import type { View } from "../view/view.ts"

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

/**
 * The key a feed (`useResourceFeed`) caches its pages under: the session's scope is part of it, so another user's
 * feed never starts from these rows.
 */
export function resourceFeedKey<F>(
  resource: { queryKey: readonly unknown[] },
  scope: SessionScope,
  query: { filter: F; search?: string | undefined; sort: readonly SortSpec[]; size: number },
): QueryKey {
  const filter = { ...query.filter, ...(query.search === undefined ? {} : { [searchKey]: query.search }) }
  return [...resource.queryKey, "feed", scope, filter, query.sort, query.size]
}

export function resourceDetailKey(resource: { queryKey: readonly unknown[] }, id: string): QueryKey {
  return [...resource.queryKey, "detail", id]
}

/** A record with the relations a page shows (`include`), apart from the plain record. */
export function resourceDetailWithKey(
  resource: { queryKey: readonly unknown[] },
  id: string,
  include: readonly string[],
): QueryKey {
  return include.length === 0 ? resourceDetailKey(resource, id) : [...resourceDetailKey(resource, id), "with", include]
}

export function resourceCountKey(resource: { queryKey: readonly unknown[] }, filter: unknown): QueryKey {
  return [...resource.queryKey, "count", filter]
}

/**
 * The key of a resource's source with a filter that always applies (a view's base filter and scope, a table's
 * `filter`): its own cache entries, apart from the unfiltered source's.
 */
export function resourceSourceKey(
  resource: { queryKey: readonly unknown[] },
  fixed: object,
  include: readonly string[] = [],
): QueryKey {
  const key = JSON.stringify(fixed)
  const base = Object.keys(fixed).length > 0 && key !== "{}" ? [...resource.queryKey, "fixed", key] : resource.queryKey
  return include.length === 0 ? base : [...base, "with", include.toSorted().join(",")]
}

/**
 * The paths a resource's table shows by default: its columns that aren't hidden, without `except` (a `hasMany`
 * tab's foreign key, and the relation column that shows it).
 */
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

// Spec: the values `ResourceTable`'s page controller passes on (text, yes/no, a list, a range or an operator).
function isFilterValue(value: unknown) {
  return isString(value) || isBoolean(value) || Array.isArray(value) || isRecord(value)
}

export type ResourceTableQuery<F> = {
  /** The page `ResourceTable` shows first for the view's state. */
  page: QueryKey
  /** Its count, when the service counts apart. */
  total: QueryKey | undefined
  /** What the service is asked for that page. */
  query: Query<F>
}

/**
 * The queries a `ResourceTable` over `view` runs first, with the keys it caches them under, so a server can fetch
 * them before the table renders (Next.js `HydrationBoundary`).
 */
export function resourceTableQuery<T, Id, F>(
  resource: Resource<T, Id, F>,
  view: View<T, F, Id>,
  filter: Partial<F> = {},
  paths: readonly string[] = [],
): ResourceTableQuery<F> {
  const include = includeOf(resource.relations, paths)
  const state = view.getState()
  const scope = view.scopes.find((entry) => entry.id === state.scope)?.filter
  const fixed = { ...view.options.baseFilter, ...scope, ...filter }
  const values = Object.fromEntries(Object.entries(state.filter).filter(([, value]) => isFilterValue(value)))
  const shown = state.search === "" ? values : { ...values, [searchKey]: state.search }
  const source = resourceSourceKey(resource, fixed, include)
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
