import type { ParamCodec } from "../codec/params.ts"
import { defineQueryCodec, type QueryCodec } from "../codec/query-codec.ts"
import { FilterKind } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import type { Resource } from "../resource/resource.ts"
import type { ResolvedFilter } from "../resource/resource-types.ts"
import { isStandardSchema, memberOf } from "../resource/standard-schema.ts"
import { isActive } from "../services/memory-query.ts"
import type { ViewScope, ViewState } from "./view-types.ts"
import { parseJson, same } from "./view-url.ts"

type ViewParamsOptions<F> = {
  codec: QueryCodec<F> | undefined
  prefix: string
  initial: ViewState<F>
  scopes: readonly ViewScope<F>[]
}

function byKind(definition: ResolvedFilter, values: readonly string[]): unknown {
  const first = values[0] ?? ""
  if (definition.kind === FilterKind.multiSelect) return [...values]
  if (definition.kind === FilterKind.boolean || definition.kind === FilterKind.checkbox) return first === "true"
  if (definition.kind === FilterKind.dateRange || definition.kind === FilterKind.numberRange) return parseJson(first)
  return first
}

/** What a list opens filtered by: the filters' own defaults. */
export function declaredFilter<T, Id, F>(resource: Resource<T, Id, F>): Partial<F> {
  const filter: Partial<F> = {}
  for (const { key, default: value } of resource.filters())
    if (value !== undefined) Object.assign(filter, { [key]: value })
  return filter
}

/** The filters a view keeps: those people choose, and those only code sets, like a customer's orders. */
export function filterKeysOf<T, Id, F>(resource: Resource<T, Id, F>): string[] {
  return [...new Set([...resource.filters().map((filter) => filter.key), ...Object.keys(resource.filterFields)])]
}

// Spec: a filter only code sets has no kind, so its schema says whether `7` is a number or an id's text.
function bySchema(field: unknown, raw: string): unknown {
  const schema = memberOf(memberOf(field, "options"), "schema")
  if (!isStandardSchema(schema)) return raw
  for (const candidate of [raw, parseJson(raw)]) {
    const result = schema["~standard"].validate(candidate)
    if (!(result instanceof Promise) && result.issues === undefined) return result.value
  }
  return undefined
}

/** A view's state in the URL: the codec's grammar for search, sort, page, size and filters, then scope, view, cols. */
export function viewParams<T, Id, F>(resource: Resource<T, Id, F>, options: ViewParamsOptions<F>) {
  const { prefix, initial, scopes } = options
  const codec = (options.codec ?? defineQueryCodec<F>()).withPrefix(prefix)
  const definitions = () => new Map(resource.filters().map((definition) => [definition.key, definition]))
  const keys = () => filterKeysOf(resource)
  const own = { scope: `${prefix}scope`, view: `${prefix}view`, cols: `${prefix}cols` }
  const owned = (name: string) => codec.owns(name, keys()) || Object.values(own).includes(name)

  function defaultOf(key: string): unknown {
    const defaults: unknown = initial.filter
    return isRecord(defaults) ? defaults[key] : undefined
  }

  function toParams(state: ViewState<F>, current: URLSearchParams) {
    const params = new URLSearchParams()
    for (const [name, value] of current) if (!owned(name)) params.append(name, value)
    if (state.search !== "") params.set(codec.names.search, state.search)
    if (!same(state.sort, resource.defaultSort) && state.sort.length > 0)
      for (const [name, value] of codec.encodeSortParams(state.sort)) params.append(name, value)
    if (state.page !== 1) params.set(codec.names.page, codec.encodePage(state.page, state.size))
    if (state.size !== initial.size) params.set(codec.names.size, String(state.size))
    if (state.scope !== undefined && state.scope !== initial.scope) params.set(own.scope, state.scope)
    if (state.view !== undefined) params.set(own.view, state.view)
    if (state.columns) params.set(own.cols, state.columns.join(","))
    const declared: Readonly<Record<string, ParamCodec | undefined>> = codec.options.params ?? {}
    for (const [key, value] of Object.entries(state.filter)) {
      if (!isActive(value)) continue
      const keepsDefault = declared[key]?.omitDefault === false
      if (!keepsDefault && same(value, defaultOf(key))) continue
      for (const entry of codec.encodeValue(key, value)) params.append(codec.paramName(key), entry)
    }
    return params
  }

  function fromParams(params: URLSearchParams, columns: readonly string[] | undefined): ViewState<F> {
    const known = definitions()
    const decoded = codec.decode(params, {
      keys: keys(),
      defaults: { filter: initial.filter, sort: resource.defaultSort, size: initial.size, page: 1, search: "" },
      decode: (key, values) => {
        const definition = known.get(key)
        return definition ? byKind(definition, values) : bySchema(resource.filterFields[key], values[0] ?? "")
      },
    })
    const scope = params.get(own.scope)
    const cols = params.get(own.cols)
    return {
      ...decoded,
      scope: scope !== null && scopes.some((entry) => entry.id === scope) ? scope : initial.scope,
      view: params.get(own.view) ?? undefined,
      columns: cols === null ? columns : cols.split(",").filter(Boolean),
    }
  }

  return { toParams, fromParams }
}
