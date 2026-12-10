import { assumeType } from "../core/assume.ts"
import type { SortSpec } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { isActive } from "../services/memory-query.ts"
import { encodeValue as encodeAsText, same } from "../view/view-url.ts"
import type { ParamCodec, ParamCodecs } from "./params.ts"
import { sortCodec, SortSyntax, type SortGrammar } from "./sort-syntax.ts"

/**
 * `app`: App SDK's own, `sort=name.asc,price.desc` and pages from 1. `rest`: `sort=name,asc&sort=price,desc` and pages
 * from 1. `spring`: Spring Data's `Pageable`, the same sort and pages from 0. Search is `q`, page `page` and size
 * `size` in all three.
 */
export const QueryPreset = { app: "app", rest: "rest", spring: "spring" } as const
export type QueryPreset = (typeof QueryPreset)[keyof typeof QueryPreset]

/**
 * `number`: the page's number and size, `page=2&size=25`. `offset`: the rows to skip and the most to return,
 * `offset=25&limit=25`; a query whose offset falls inside a page reads as that page.
 */
export const PageStyle = { number: "number", offset: "offset" } as const
export type PageStyle = (typeof PageStyle)[keyof typeof PageStyle]

export type PageGrammar = {
  /** Default `PageStyle.number`. */
  style?: PageStyle
  /** The first page's number in the query, with `PageStyle.number`. The app's own pages always start at 1. */
  base?: 0 | 1
  /** Default `page`, and `offset` with `PageStyle.offset`. */
  name?: string
  /** The page size's param. Default `size`, and `limit` with `PageStyle.offset`. */
  size?: string
}

export type QueryGrammar<F = Record<string, unknown>> = {
  /** Sort, page and search as the preset writes them, before the sections below. Default `QueryPreset.app`. */
  preset?: QueryPreset
  /** Before every name: `orders.`, for two lists on one page. */
  prefix?: string
  /** By filter key. A filter without one keeps its key as the name and writes its value as text. */
  params?: ParamCodecs<F>
  /** The search text's param. Default `q`. */
  search?: string
  sort?: SortGrammar
  page?: PageGrammar
}

export type QueryState<F = Record<string, unknown>> = {
  filter: Partial<F>
  search: string
  sort: readonly SortSpec[]
  /** From 1, whatever the query's base. */
  page: number
  size: number
}

export type QueryNames = {
  readonly search: string
  /** With `SortSyntax.pair`, the field's param. */
  readonly sort: string
  /** `SortSyntax.pair`'s direction param; absent with the other syntaxes. */
  readonly order?: string
  /** With `PageStyle.offset`, the offset's param. */
  readonly page: string
  readonly size: string
}

export type QueryDecodeOptions<F> = {
  /** Taken for what the query leaves out. */
  defaults?: Partial<QueryState<F>>
  /** The filters to read. Default the keys in `params`. */
  keys?: readonly string[]
  /** Reads a filter without its own `decode`. Default: one value as text, several as a list. */
  decode?: (key: string, values: readonly string[]) => unknown
}

export type QueryEncodeOptions<F> = {
  /** What equals them is left out. Without them, page and size are always written. */
  defaults?: Partial<QueryState<F>>
  /** The filters `merge` replaces. Default the keys in `params` and in the state's filter. */
  keys?: readonly string[]
}

export type QueryCodec<F = Record<string, unknown>> = {
  /** What `defineQueryCodec` was given. */
  readonly options: QueryGrammar<F>
  /** The same as `options`. */
  readonly grammar: QueryGrammar<F>
  /** With the prefix. */
  readonly names: QueryNames
  /** A filter's param, with the prefix. */
  paramName(key: string): string
  /** The filter key a param holds, or `undefined` for one that isn't a filter's. */
  keyOf(name: string): string | undefined
  encodeValue(key: string, value: unknown): string[]
  decodeValue(key: string, values: readonly string[], fallback?: (values: readonly string[]) => unknown): unknown
  /** The sort param's values; with `SortSyntax.pair`, the field's only (`encodeSortParams` writes both). */
  encodeSort(sort: readonly SortSpec[]): string[]
  /** With `SortSyntax.pair`, every field ascends (`decodeSortParams` reads the directions). */
  decodeSort(values: readonly string[]): SortSpec[] | undefined
  /** Every sort param, in order, in every syntax. */
  encodeSortParams(sort: readonly SortSpec[]): URLSearchParams
  /** The sort in the query's params, in every syntax; `undefined` when it has none. */
  decodeSortParams(params: URLSearchParams): SortSpec[] | undefined
  /** The page param's value; `PageStyle.offset` counts rows with `size`, 25 when not given. */
  encodePage(page: number, size?: number): string
  /** `undefined` for a value that isn't a page; `PageStyle.offset` reads it with `size`, 25 when not given. */
  decodePage(raw: string | null, size?: number): number | undefined
  encode(state: Partial<QueryState<F>>, options?: QueryEncodeOptions<F>): URLSearchParams
  decode(params: URLSearchParams, options?: QueryDecodeOptions<F>): QueryState<F>
  /** `current` with the params this codec writes replaced by `state`'s; the others stay. */
  merge(current: URLSearchParams, state: Partial<QueryState<F>>, options?: QueryEncodeOptions<F>): URLSearchParams
  /** Search, sort, page, size and the filters in `params` or `keys`. */
  owns(name: string, keys?: readonly string[]): boolean
  /** The same grammar under another prefix, put before its own. */
  withPrefix(prefix: string): QueryCodec<F>
}

const defaultSize = 25

const presets = {
  [QueryPreset.app]: { sort: { syntax: SortSyntax.dotted }, page: { base: 1 } },
  [QueryPreset.rest]: { sort: { syntax: SortSyntax.comma }, page: { base: 1 } },
  [QueryPreset.spring]: { sort: { syntax: SortSyntax.comma }, page: { base: 0 } },
} as const satisfies Record<
  QueryPreset,
  { sort: Required<Pick<SortGrammar, "syntax">>; page: Required<Pick<PageGrammar, "base">> }
>

function wholeNumber(raw: string | null) {
  if (raw === null || raw.trim() === "") return undefined
  const value = Number(raw)
  return Number.isInteger(value) ? value : undefined
}

function defaultDecode(values: readonly string[]): unknown {
  return values.length > 1 ? [...values] : values[0]
}

/**
 * One direction of a list's query: the browser's URL or the backend's request. `decode(encode(state))` gives the
 * state back for every value the grammar can write.
 */
export function defineQueryCodec<F = Record<string, unknown>>(grammar: QueryGrammar<F> = {}): QueryCodec<F> {
  const preset = presets[grammar.preset ?? QueryPreset.app]
  const prefix = grammar.prefix ?? ""
  const params: Readonly<Record<string, ParamCodec | undefined>> = grammar.params ?? {}
  const base = grammar.page?.base ?? preset.page.base
  const byOffset = grammar.page?.style === PageStyle.offset
  const syntax = grammar.sort?.syntax ?? preset.sort.syntax
  const paired = syntax === SortSyntax.pair
  const order = `${prefix}${grammar.sort?.order ?? "sortOrder"}`
  const names: QueryNames = {
    search: `${prefix}${grammar.search ?? "q"}`,
    sort: `${prefix}${grammar.sort?.name ?? (paired ? "sortField" : "sort")}`,
    ...(paired ? { order } : {}),
    page: `${prefix}${grammar.page?.name ?? (byOffset ? "offset" : "page")}`,
    size: `${prefix}${grammar.page?.size ?? (byOffset ? "limit" : "size")}`,
  }
  const sorts = sortCodec({ ...grammar.sort, syntax }, { sort: names.sort, order })
  const paramName = (key: string) => `${prefix}${params[key]?.name ?? key}`
  const declared = Object.keys(params)
  const byName = new Map(declared.map((key) => [paramName(key), key]))
  const fixed = new Set(Object.values(names))

  function keyOf(name: string) {
    if (fixed.has(name)) return undefined
    const key = byName.get(name)
    if (key !== undefined) return key
    return name.startsWith(prefix) ? name.slice(prefix.length) : undefined
  }

  function encodeParamValue(key: string, value: unknown): string[] {
    const param = params[key]
    if (!param?.encode) return encodeAsText(value)
    const written = param.encode(value)
    if (written === undefined) return []
    return isString(written) ? [written] : [...written]
  }

  function decodeValue(key: string, values: readonly string[], fallback = defaultDecode): unknown {
    const param = params[key]
    return param?.decode ? param.decode(values) : fallback(values)
  }

  const encodePage = (page: number, size = defaultSize) => String(byOffset ? (page - 1) * size : page - 1 + base)
  function decodePage(raw: string | null, size = defaultSize) {
    const value = wholeNumber(raw)
    if (value === undefined) return undefined
    const page = byOffset ? (value < 0 ? 0 : Math.floor(value / size) + 1) : value - base + 1
    return page >= 1 ? page : undefined
  }

  function defaultFilterOf(key: string, defaults: Partial<QueryState<F>> | undefined): unknown {
    const own = params[key]?.default
    if (own !== undefined) return own
    const filter: unknown = defaults?.filter
    return isRecord(filter) ? filter[key] : undefined
  }

  function encode(state: Partial<QueryState<F>>, options: QueryEncodeOptions<F> = {}) {
    const { defaults } = options
    const out = new URLSearchParams()
    if (state.search !== undefined && state.search !== "" && state.search !== defaults?.search)
      out.set(names.search, state.search)
    if (state.sort && state.sort.length > 0 && (defaults?.sort === undefined || !same(state.sort, defaults.sort)))
      for (const [name, value] of sorts.entries(state.sort)) out.append(name, value)
    if (state.page !== undefined && state.page !== defaults?.page)
      out.set(names.page, encodePage(state.page, state.size ?? defaults?.size))
    if (state.size !== undefined && state.size !== defaults?.size) out.set(names.size, String(state.size))
    for (const [key, value] of Object.entries(state.filter ?? {})) {
      if (!isActive(value)) continue
      if (params[key]?.omitDefault !== false && same(value, defaultFilterOf(key, defaults))) continue
      for (const entry of encodeParamValue(key, value)) out.append(paramName(key), entry)
    }
    return out
  }

  function decode(query: URLSearchParams, options: QueryDecodeOptions<F> = {}): QueryState<F> {
    const { defaults } = options
    const filter: Record<string, unknown> = {}
    for (const key of options.keys ?? declared) {
      const values = query.getAll(paramName(key))
      const fallback = options.decode ? (raw: readonly string[]) => options.decode?.(key, raw) : undefined
      const value = values.length === 0 ? undefined : decodeValue(key, values, fallback)
      const chosen = value === undefined ? defaultFilterOf(key, defaults) : value
      if (chosen !== undefined) filter[key] = chosen
    }
    const given = wholeNumber(query.get(names.size))
    const size = given !== undefined && given > 0 ? given : (defaults?.size ?? defaultSize)
    return {
      // Workaround: each value was read by its own key's codec or the caller's `decode`, so they are values of `F`.
      filter: assumeType<Partial<F>>(filter),
      search: query.get(names.search) ?? defaults?.search ?? "",
      sort: sorts.read(query) ?? defaults?.sort ?? [],
      page: decodePage(query.get(names.page), size) ?? defaults?.page ?? 1,
      size,
    }
  }

  const owns = (name: string, keys: readonly string[] = declared) =>
    fixed.has(name) || byName.has(name) || keys.some((key) => paramName(key) === name)

  return {
    options: grammar,
    grammar,
    names,
    paramName,
    keyOf,
    encodeValue: encodeParamValue,
    decodeValue,
    encodeSort: sorts.encode,
    decodeSort: sorts.decode,
    encodeSortParams: (sort) => new URLSearchParams(sorts.entries(sort)),
    decodeSortParams: sorts.read,
    encodePage,
    decodePage,
    encode,
    decode,
    merge(current, state, options) {
      const next = new URLSearchParams()
      const keys = options?.keys ?? [...declared, ...Object.keys(state.filter ?? {})]
      for (const [name, value] of current) if (!owns(name, keys)) next.append(name, value)
      for (const [name, value] of encode(state, options)) next.append(name, value)
      return next
    },
    owns,
    withPrefix: (outer) => defineQueryCodec({ ...grammar, prefix: `${outer}${prefix}` }),
  }
}
