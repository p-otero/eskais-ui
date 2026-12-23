import { isBoolean, isFunction, isNumber, isOneOf, isRecord, isString } from "../core/guards.ts"

/**
 * Where `write` puts a param it changes. `kept` leaves each one where the URL had it and adds a new one at the end;
 * `declared` rewrites them all in the order they're declared, after the URL's other params.
 */
export const UrlParamOrder = { kept: "kept", declared: "declared" } as const
export type UrlParamOrder = (typeof UrlParamOrder)[keyof typeof UrlParamOrder]

/** One search param of a `defineUrlState` without a schema: how it reads, writes and checks its value. */
export type UrlParam<V> = {
  /** The param's name in the query. Default the key. */
  readonly name?: string | undefined
  /** The value when the param is absent or doesn't read. */
  readonly default: V
  /** Leave the param out when it holds its default. Default true. */
  readonly omitDefault?: boolean | undefined
  /** Every value the param has, in order; `undefined` takes the default. */
  decode(values: readonly string[]): V | undefined
  /** `undefined` leaves the param out; a list writes it once per entry. */
  encode(value: V): string | readonly string[] | undefined
  /** Whether a value set from code is one this param holds; another takes the default. */
  accepts(value: unknown): value is V
}

// oxlint-disable-next-line typescript/no-explicit-any -- a record of params mixes value types; each reads its own
export type AnyUrlParam = UrlParam<any>

export type UrlParams = { readonly [key: string]: AnyUrlParam }

/** The values a record of params reads: each key's value type. */
export type UrlParamValues<Params extends UrlParams> = {
  -readonly [Key in keyof Params]: Params[Key] extends UrlParam<infer V> ? V : never
}

export type UrlParamOptions = {
  /** The param's name in the query. Default the key. */
  name?: string
  /** Leave the param out when it holds its default. Default true. */
  omitDefault?: boolean
}

function param<V>(
  fallback: V,
  options: UrlParamOptions,
  parts: Pick<UrlParam<V>, "decode" | "encode" | "accepts">,
): UrlParam<V> {
  return {
    default: fallback,
    ...(options.name === undefined ? {} : { name: options.name }),
    ...(options.omitDefault === undefined ? {} : { omitDefault: options.omitDefault }),
    decode: parts.decode,
    encode: parts.encode,
    accepts: parts.accepts,
  }
}

const first = (values: readonly string[]) => {
  const value = values[0]
  return value === undefined || value === "" ? undefined : value
}

/** Free text: `null` when absent, unless given a default. */
export function textParam(fallback?: undefined, options?: UrlParamOptions): UrlParam<string | null>
export function textParam(fallback: string, options?: UrlParamOptions): UrlParam<string>
export function textParam(fallback: string | null = null, options: UrlParamOptions = {}): UrlParam<string | null> {
  return param(fallback, options, {
    decode: first,
    encode: (value) => value ?? undefined,
    accepts: (value): value is string | null => (fallback === null && value === null) || isString(value),
  })
}

/** One of `values`: anything else reads as the default, `null` unless given one. */
export function enumParam<const V extends string>(
  values: readonly V[],
  fallback?: undefined,
  options?: UrlParamOptions,
): UrlParam<V | null>
export function enumParam<const V extends string>(
  values: readonly V[],
  fallback: NoInfer<V>,
  options?: UrlParamOptions,
): UrlParam<V>
export function enumParam<const V extends string>(
  values: readonly V[],
  fallback: V | null = null,
  options: UrlParamOptions = {},
): UrlParam<V | null> {
  const accepts = (value: unknown): value is V | null => (fallback === null && value === null) || isOneOf(values, value)
  return param(fallback, options, {
    decode: (raw) => {
      const value = first(raw)
      return isOneOf(values, value) ? value : undefined
    },
    encode: (value) => value ?? undefined,
    accepts,
  })
}

export type NumberParamOptions = UrlParamOptions & {
  min?: number
  max?: number
  /** Only whole numbers read. */
  integer?: boolean
}

/** A finite number, within `min` and `max` when given: `null` when absent, unless given a default. */
export function numberParam(fallback?: undefined, options?: NumberParamOptions): UrlParam<number | null>
export function numberParam(fallback: number, options?: NumberParamOptions): UrlParam<number>
export function numberParam(fallback: number | null = null, options: NumberParamOptions = {}): UrlParam<number | null> {
  const { min = -Infinity, max = Infinity, integer = false } = options
  const fits = (value: unknown): value is number =>
    isNumber(value) && Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value))
  return param(fallback, options, {
    decode: (raw) => {
      const text = first(raw)
      const value = text === undefined ? undefined : Number(text)
      return fits(value) ? value : undefined
    },
    encode: (value) => (value === null ? undefined : String(value)),
    accepts: (value): value is number | null => (fallback === null && value === null) || fits(value),
  })
}

export type BooleanParamOptions = UrlParamOptions & {
  /** What `true` writes. Default `1`. */
  on?: string
  /** What `false` writes; by default `false` leaves the param out. */
  off?: string
}

/** `true` as `1` (`true` reads too) and `false` left out, unless `off` names it. Default `false`. */
export function booleanParam(fallback = false, options: BooleanParamOptions = {}): UrlParam<boolean> {
  const on = options.on ?? "1"
  const { off } = options
  return param(fallback, options, {
    decode: (raw) => {
      const value = raw[0]
      if (value === on || value === "true") return true
      if (value === off || value === "false" || value === "0") return false
      return undefined
    },
    encode: (value) => (value ? on : off),
    accepts: isBoolean,
  })
}

export type ListParamsOptions = UrlParamOptions & {
  /** One param joined by this (`status=a,b`) instead of one param per value; reading accepts both. */
  join?: string
}

function list<V extends string>(
  fallback: readonly V[],
  options: ListParamsOptions,
  item: (value: unknown) => value is V,
): UrlParam<readonly V[]> {
  const { join } = options
  return param(fallback, options, {
    decode: (raw) => {
      const items = join === undefined ? raw : raw.flatMap((value) => value.split(join))
      const kept = items.map((entry) => entry.trim()).filter(item)
      return kept.length === 0 ? undefined : kept
    },
    encode: (values) => (join === undefined ? values : values.length === 0 ? undefined : values.join(join)),
    accepts: (value): value is readonly V[] => Array.isArray(value) && value.every(item),
  })
}

const isFilled = (value: unknown): value is string => isString(value) && value !== ""

/** A list of free text, as repeated params or joined in one. Default empty. */
export function textListParam(
  fallback: readonly string[] = [],
  options: ListParamsOptions = {},
): UrlParam<readonly string[]> {
  return list(fallback, options, isFilled)
}

/** A list of `values`, as repeated params or joined in one; another entry is dropped. Default empty. */
export function enumListParam<const V extends string>(
  values: readonly V[],
  fallback: readonly NoInfer<V>[] = [],
  options: ListParamsOptions = {},
): UrlParam<readonly V[]> {
  return list(fallback, options, (value): value is V => isOneOf(values, value))
}

export function isUrlParams(value: unknown): value is UrlParams {
  return (
    isRecord(value) &&
    !("~standard" in value) &&
    Object.values(value).every((entry) => isRecord(entry) && isFunction(entry.decode) && isFunction(entry.accepts))
  )
}

/**
 * The search with `changes` written in: each changed name keeps the place its first entry had, and one the search
 * lacked goes at the end, in the order of `changes`. A name whose list is empty leaves the search.
 */
export function writeKept(params: URLSearchParams, changes: ReadonlyMap<string, readonly string[]>): URLSearchParams {
  const next = new URLSearchParams()
  const written = new Set<string>()
  for (const [name, value] of params) {
    const changed = changes.get(name)
    if (changed === undefined) {
      next.append(name, value)
      continue
    }
    if (written.has(name)) continue
    written.add(name)
    for (const entry of changed) next.append(name, entry)
  }
  for (const [name, values] of changes) {
    if (written.has(name)) continue
    for (const entry of values) next.append(name, entry)
  }
  return next
}
