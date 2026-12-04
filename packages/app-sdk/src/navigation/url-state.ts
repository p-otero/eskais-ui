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

/** A page's search params as Next.js hands them to a server component, or a query string, or the params. */
export type SearchInput = string | URLSearchParams | Readonly<Record<string, string | readonly string[] | undefined>>

export type UrlStateOptions = {
  /** Prefixes every param (`orders.status`), for two states on one page. */
  key?: string
  /** Reads the schema's fields; Zod 4 by default. */
  introspect?: Introspect
}

/** Typed state in the URL's search params, from a schema whose every field is optional or has a default. */
export type UrlState<Values> = {
  readonly schema: StandardSchema<unknown, Values>
  /** The state the URL holds. A param the schema rejects is dropped, so it takes its default. */
  parse(search: SearchInput): Values
  /** `search` with `values` written over the state's own params; defaults are left out. `""` or `?…`. */
  write(values: Values, search?: string): string
  /** The state of a URL with none of its params. */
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

function settle<Values>(result: StandardResult<Values> | Promise<StandardResult<Values>>): StandardResult<Values> {
  if (result instanceof Promise) throw new TypeError("defineUrlState needs a schema that validates synchronously.")
  return result
}

/**
 * Typed URL state from a schema: filters and tabs outside a resource view. `parse` reads a query string or a Next.js
 * page's `searchParams`, so a server component reads what the browser will; `write` keeps the URL's other params.
 */
export function defineUrlState<Values extends object>(
  schema: StandardSchema<unknown, Values>,
  options: UrlStateOptions = {},
): UrlState<Values> {
  const typed = schema
  const prefix = options.key === undefined ? "" : `${options.key}.`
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
      const values = params.getAll(`${prefix}${property.key}`)
      const first = values[0]
      if (first === undefined) continue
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
    for (const property of properties) params.delete(`${prefix}${property.key}`)
    for (const property of properties) {
      const value: unknown = Reflect.get(Object(values), property.key)
      const fallback: unknown = Reflect.get(Object(empty), property.key)
      if (value === undefined || value === null || same(value, fallback)) continue
      for (const entry of encode(value)) params.append(`${prefix}${property.key}`, entry)
    }
    const text = params.toString()
    return text === "" ? "" : `?${text}`
  }

  return { schema: typed, parse, write, defaults }
}
