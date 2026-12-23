import { isFunction, isRecord } from "../core/guards.ts"
import { extendFollowing } from "../i18n/current-locale.ts"
import type { AnyResource, ResolvedScope, Resource, ResourceScope } from "./resource-types.ts"

const scopedByKey = new Map<string, AnyResource>()

export function resolveScope(scope: ResourceScope | undefined): ResolvedScope | undefined {
  if (!scope) return undefined
  const { parent, key } = scope
  return { parent: () => (isFunction(parent) ? parent() : parent), key }
}

export function registerScoped(resource: AnyResource) {
  if (resource.scope) scopedByKey.set(resource.key, resource)
}

/** The resources defined with a `scope` under `parent`. */
export function scopedUnder(parent: AnyResource): AnyResource[] {
  return [...scopedByKey.values()].filter((resource) => resource.scope?.parent().key === parent.key)
}

/** `{ projectId: 7 }` for a resource bound with `at(7)`; empty otherwise. */
export function parentFilter(resource: {
  readonly parent: { key: string; id: unknown } | undefined
}): Readonly<Record<string, unknown>> {
  return resource.parent ? { [resource.parent.key]: resource.parent.id } : {}
}

type RouteSegments = { base: string; create: string; edit: string }

export function boundResource<T, Id, F, Key extends string>(
  from: Resource<T, Id, F, Key>,
  scope: ResolvedScope,
  routes: RouteSegments,
  parentId: unknown,
): Resource<T, Id, F, Key> {
  const parent = scope.parent()
  const prefix = `${parent.paths.detail(parentId)}/${routes.base}`
  const own = { [scope.key]: parentId }
  const notParent = (key: string) => key !== scope.key
  const detail = (id: Id) => `${prefix}/${encodeURIComponent(from.idKey(id))}`
  const parentKey = parent.idKey(parentId)
  return extendFollowing(from, {
    parent: { resource: parent, key: scope.key, id: parentId },
    filterOf: (value) => from.filterOf({ ...(isRecord(value) ? value : {}), ...own }),
    columns: (chosen) =>
      chosen === undefined
        ? from.columns().filter((column) => notParent(column.key) && column.relation?.key !== scope.key)
        : from.columns(chosen),
    recordColumns: () =>
      from.recordColumns().filter((column) => notParent(column.key) && column.relation?.key !== scope.key),
    formFields: (stage) => from.formFields(stage).filter((field) => notParent(field.key)),
    filters: () => from.filters().filter((filter) => notParent(filter.key)),
    paths: {
      list: () => prefix,
      create: () => `${prefix}/${routes.create}`,
      detail,
      edit: (id) => `${detail(id)}/${routes.edit}`,
      tab: (id, relation) => `${detail(id)}/${encodeURIComponent(relation)}`,
      record: (row) => detail(from.idOf(row)),
    },
    match(pathname) {
      const found = from.match(pathname)
      return found?.parent === parentKey ? found : undefined
    },
    in: (locale) => from.in(locale).at(parentId),
    at: (other) => from.at(other),
  })
}
