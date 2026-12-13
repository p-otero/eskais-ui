import { JsonType } from "../core/constants.ts"
import { isBoolean, isNumber, isString } from "../core/guards.ts"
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

/** Every field of the schema must be optional or have a default. */
export function defineUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options: UrlStateOptions<NoInfer<Values>> = {},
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
    const params = paramsOf(search)
    const empty: unknown = defaults()
    for (const property of properties) params.delete(nameOf(property.key))
    for (const property of properties) {
      const codec = codecs[property.key]
      const value: unknown = Reflect.get(Object(values), property.key)
      const fallback: unknown = Reflect.get(Object(empty), property.key)
      if (value === undefined || value === null) continue
      if (codec?.omitDefault !== false && same(value, fallback)) continue
      for (const entry of codec?.encode ? written(codec.encode(value)) : encode(value))
        params.append(nameOf(property.key), entry)
    }
    const text = params.toString()
    return text === "" ? "" : `?${text}`
  }

  return { schema: typed, options, parse, write, defaults }
}
