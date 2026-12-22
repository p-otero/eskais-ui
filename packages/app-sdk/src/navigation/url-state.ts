import { assumeType } from "../core/assume.ts"
import { JsonType } from "../core/constants.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import {
  issuePath,
  zodIntrospect,
  type Introspect,
  type SchemaProperty,
  type StandardResult,
  type StandardSchema,
} from "../resource/schema.ts"
import { parseJson, same } from "../view/view-url.ts"
import type { ParamCodec, ParamCodecs } from "../codec/params.ts"
import { isUrlParams, UrlParamOrder, writeKept, type UrlParams, type UrlParamValues } from "./url-params.ts"

export type SearchInput = string | URLSearchParams | Readonly<Record<string, string | readonly string[] | undefined>>

export type UrlStateOptions<Values = Record<string, unknown>> = {
  /** Prefixes every param: `orders.status`. */
  key?: string
  /** Zod 4 by default. */
  introspect?: Introspect
  /**
   * By field: its name in the URL and how its value reads and writes (`flagParam()` for `past=1`). The schema still
   * validates what `decode` gives and sets the defaults; `omitDefault: false` keeps a default in the URL.
   */
  params?: ParamCodecs<Values>
  /** Where `write` puts the params it changes. Default `UrlParamOrder.declared`. */
  order?: UrlParamOrder
}

export type UrlParamsStateOptions = {
  /** Prefixes every param: `orders.status`. */
  key?: string
  /** Where `write` puts the params it changes. Default `UrlParamOrder.kept`. */
  order?: UrlParamOrder
}

export type UrlState<Values> = {
  readonly schema: StandardSchema<unknown, Values>
  /** What `defineUrlState` was given beside the schema. */
  readonly options: UrlStateOptions<Values>
  /** A param the schema rejects takes its default. */
  parse(search: SearchInput): Values
  /** Keeps `search`'s other params and leaves defaults out. `""` or `?…`. */
  write(values: Values, search?: string): string
  defaults(): Values
}

function paramsOf(search: SearchInput): URLSearchParams {
  if (isString(search) || search instanceof URLSearchParams) return new URLSearchParams(search)
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(search)) {
    if (value === undefined) continue
    for (const entry of isString(value) ? [value] : value) params.append(name, entry)
  }
  return params
}

function scalar(raw: string, type: JsonType | undefined): unknown {
  if (type === JsonType.number || type === JsonType.integer) {
    const value = Number(raw)
    return raw.trim() === "" || Number.isNaN(value) ? raw : value
  }
  if (type === JsonType.boolean) return raw === "true" ? true : raw === "false" ? false : raw
  if (type === JsonType.object) return parseJson(raw)
  return raw
}

function encode(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(encode)
  if (value instanceof Date) return [value.toISOString()]
  if (isString(value)) return [value]
  if (isNumber(value) || isBoolean(value)) return [String(value)]
  return [JSON.stringify(value)]
}

function written(value: string | readonly string[] | undefined): readonly string[] {
  if (value === undefined) return []
  return isString(value) ? [value] : value
}

function settle<Values>(result: StandardResult<Values> | Promise<StandardResult<Values>>): StandardResult<Values> {
  if (result instanceof Promise) throw new TypeError("defineUrlState needs a schema that validates synchronously.")
  return result
}

/**
 * Search params as typed values. Given a schema, every field must be optional or have a default. Given a record of
 * params (`{ view: enumParam(VIEWS, "tasks"), project: textParam() }`), no schema is needed, and `write` keeps each
 * param where the URL had it.
 */
export function defineUrlState<const Params extends UrlParams>(
  params: Params,
  options?: UrlParamsStateOptions,
): UrlState<UrlParamValues<Params>>
export function defineUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options?: UrlStateOptions<NoInfer<Values>>,
): UrlState<Values>
export function defineUrlState<Values extends object>(
  given: StandardSchema<unknown, Values> | UrlParams,
  options: UrlStateOptions<NoInfer<Values>> | UrlParamsStateOptions = {},
): UrlState<Values> | UrlState<UrlParamValues<UrlParams>> {
  if (isUrlParams(given)) return paramsState(given, options)
  return schemaState(given, options)
}

function schemaState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options: UrlStateOptions<Values>,
): UrlState<Values> {
  const typed = schema
  const prefix = options.key === undefined ? "" : `${options.key}.`
  const codecs: Readonly<Record<string, ParamCodec | undefined>> = options.params ?? {}
  const nameOf = (key: string) => `${prefix}${codecs[key]?.name ?? key}`
  const properties: readonly SchemaProperty[] = (options.introspect ?? zodIntrospect)(schema) ?? []
  const validate = (value: Record<string, unknown>) => settle(typed["~standard"].validate(value))

  function read(raw: Record<string, unknown>): Values {
    let given = raw
    for (;;) {
      const result = validate(given)
      if (result.issues === undefined) return result.value
      const rejected = new Set(result.issues.map((issue) => issuePath(issue).split(".")[0] ?? ""))
      const kept = Object.entries(given).filter(([key]) => !rejected.has(key))
      if (kept.length === Object.keys(given).length)
        throw new TypeError(
          `defineUrlState: every field needs a default or to be optional (${[...rejected].join(", ")}).`,
        )
      given = Object.fromEntries(kept)
    }
  }

  let initial: { values: Values } | undefined
  const defaults = () => (initial ??= { values: read({}) }).values

  function parse(search: SearchInput): Values {
    const params = paramsOf(search)
    const raw: Record<string, unknown> = {}
    for (const property of properties) {
      const values = params.getAll(nameOf(property.key))
      const first = values[0]
      if (first === undefined) continue
      const decode = codecs[property.key]?.decode
      if (decode) {
        const decoded = decode(values)
        if (decoded !== undefined) raw[property.key] = decoded
        continue
      }
      raw[property.key] =
        property.type === JsonType.array
          ? values.map((entry) => scalar(entry, property.items?.type))
          : scalar(first, property.type)
    }
    return read(raw)
  }

  function write(values: Values, search = ""): string {
    const empty: unknown = defaults()
    const changes = new Map<string, readonly string[]>()
    for (const property of properties) {
      const codec = codecs[property.key]
      const value: unknown = Reflect.get(Object(values), property.key)
      const fallback: unknown = Reflect.get(Object(empty), property.key)
      const left = value === undefined || value === null || (codec?.omitDefault !== false && same(value, fallback))
      changes.set(nameOf(property.key), left ? [] : codec?.encode ? written(codec.encode(value)) : encode(value))
    }
    return searchText(paramsOf(search), changes, options.order ?? UrlParamOrder.declared)
  }

  return { schema: typed, options, parse, write, defaults }
}

function searchText(
  params: URLSearchParams,
  changes: ReadonlyMap<string, readonly string[]>,
  order: UrlParamOrder,
): string {
  let next = params
  if (order === UrlParamOrder.kept) next = writeKept(params, changes)
  else {
    for (const name of changes.keys()) next.delete(name)
    for (const [name, values] of changes) for (const entry of values) next.append(name, entry)
  }
  const text = next.toString()
  return text === "" ? "" : `?${text}`
}

function paramsState<Params extends UrlParams>(
  params: Params,
  options: UrlParamsStateOptions,
): UrlState<UrlParamValues<Params>> {
  type Values = UrlParamValues<Params>
  const prefix = options.key === undefined ? "" : `${options.key}.`
  const entries = Object.entries(params)
  const nameOf = (key: string) => `${prefix}${params[key]?.name ?? key}`
  // Workaround: each key takes its param's value type, which `Object.fromEntries` can't carry to the record.
  const record = (pick: (key: string) => unknown) =>
    assumeType<Values>(Object.fromEntries(entries.map(([key]) => [key, pick(key)])))
  const defaults = () => record((key) => params[key]?.default)
  const checked = (input: unknown) =>
    record((key) => {
      const value: unknown = isRecord(input) ? input[key] : undefined
      const own = params[key]
      return own !== undefined && own.accepts(value) ? value : own?.default
    })
  const schema: StandardSchema<unknown, Values> = {
    "~standard": { version: 1, vendor: "app-sdk", validate: (input) => ({ value: checked(input) }) },
  }
  function parse(search: SearchInput): Values {
    const found = paramsOf(search)
    return record((key) => {
      const own = params[key]
      const values = found.getAll(nameOf(key))
      return (values.length === 0 ? undefined : own?.decode(values)) ?? own?.default
    })
  }
  function write(values: Values, search = ""): string {
    const valid = checked(values)
    const changes = new Map<string, readonly string[]>()
    for (const [key, own] of entries) {
      const value: unknown = Reflect.get(valid, key)
      const left = own.omitDefault !== false && same(value, own.default)
      changes.set(nameOf(key), left ? [] : written(own.encode(value)))
    }
    return searchText(paramsOf(search), changes, options.order ?? UrlParamOrder.kept)
  }
  return { schema, options, parse, write, defaults }
}
