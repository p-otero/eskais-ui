import { FormStage, RelationKind } from "../../core/constants.ts"
import type { Version } from "../../core/contracts.ts"
import { isString } from "../../core/guards.ts"
import type { AnyResource } from "../../resource/resource.ts"
import { valueAt } from "../../services/memory-query.ts"
import { isSegments, type RouteParams } from "../screen.ts"

export type HandlerRoute = {
  /** `null` for a path deeper than one id. */
  id: string | undefined | null
  /** The route's other params, the scope's key parsed as its parent's id. */
  fixed: Readonly<Record<string, unknown>>
}

function idSegments(params: RouteParams, name: string | undefined): [string | undefined, RouteParams[string]] {
  if (name !== undefined || params.id !== undefined) return [name ?? "id", params[name ?? "id"]]
  const catchAll = Object.entries(params).find(([, value]) => isSegments(value))
  return catchAll ? [catchAll[0], catchAll[1]] : [undefined, undefined]
}

export function routeOf(resource: AnyResource, params: RouteParams, name: string | undefined): HandlerRoute {
  const [idName, raw] = idSegments(params, name)
  const segments = raw === undefined ? [] : isSegments(raw) ? raw : [raw]
  const scope = resource.scope
  const fixed: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    if (key === idName || !isString(value)) continue
    fixed[key] = scope?.key === key ? scope.parent().parseId(value) : value
  }
  return { id: segments.length > 1 ? null : segments[0], fixed }
}

/** Whether `row` has the route's values: `/projects/7/tasks/12` serves task 12 only when it's in project 7. */
export function inRoute(row: unknown, fixed: Readonly<Record<string, unknown>>): boolean {
  return Object.entries(fixed).every(([key, value]) => String(valueAt(row, key)) === String(value))
}

/** What a list may filter on: what the resource already shows or declares, never a field it keeps hidden. */
export function filterableKeys(
  resource: AnyResource,
  fixed: Readonly<Record<string, unknown>>,
  extra: readonly string[] = [],
): ReadonlySet<string> {
  const keys = new Set<string>([...Object.keys(fixed), ...extra])
  for (const filter of resource.filters()) keys.add(filter.key)
  for (const key of Object.keys(resource.filterFields)) keys.add(key)
  for (const column of resource.columns()) keys.add(column.key)
  for (const stage of [FormStage.create, FormStage.edit])
    for (const field of resource.formFields(stage)) keys.add(field.key)
  for (const relation of Object.values(resource.relations))
    if (relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany) keys.add(relation.key)
  if (resource.scope) keys.add(resource.scope.key)
  return keys
}

const quoted = (text: string) => text.startsWith('"') || text.startsWith('W/"')

/** The `ETag` for a version: quoted, as RFC 9110 writes it, unless it already is. */
export function etagOf(version: Version): string {
  const text = String(version)
  return quoted(text) ? text : `"${text}"`
}

/** Whether an `If-Match` names `version`, raw (a resource's `concurrency`) or as the `ETag` this handler sent. */
export function matchesVersion(sent: string, version: Version): boolean {
  return sent === String(version) || sent === etagOf(version)
}
