import { FilterOp, hasGroups } from "@/lib/filter-ast"
import {
  isActiveValue,
  searchFieldOf,
  isDateInput,
  isNumberFilter,
  isNumberOp,
  type DateInput,
  type DateRange,
  type FilterField,
  type FilterSchema,
  type FilterValues,
  type NumberFilter,
} from "@/lib/filter-schema"
import { assumeType, isRecord, isStringArray } from "@/lib/narrow"
import type { SortSpec } from "@/lib/page-source"
import { UrlSortSyntax, urlGrammarOf, type UrlGrammar, type UrlParamGrammar } from "@/lib/url-grammar"

/** What a table keeps in the URL: schema values, never the wire format. */
type PageUrlState<F> = {
  filter: F
  sort: readonly SortSpec[]
  page: number
  size: number
  cursor?: string | null
}

type UrlCodecOptions<V = Record<string, unknown>> = {
  /** `"fields"` (default) writes one readable param per filter, or `"encoded"` one `f` param for everything. */
  format?: "fields" | "encoded"
  /** Prefixes every param, for two tables on one page: `prefix: "tasks."`. */
  prefix?: string
  /** The encoded filter's param. Default `"f"`. */
  param?: string
  pageParam?: string
  sizeParam?: string
  sortParam?: string
  cursorParam?: string
  /** Values left out of the URL. Default size 25, no sort. */
  defaults?: { size?: number; sort?: readonly SortSpec[] }
  /**
   * Per-param names and values, the sort syntax and aliases, and the page's params and first number, for a URL that a
   * spec or another app already fixed (`?assignee=me&sort=-sla&page=1`). Its names win over the `…Param` options.
   */
  grammar?: UrlGrammar<V>
}

type UrlCodec<F> = {
  encode(state: PageUrlState<F>): URLSearchParams
  decode(params: URLSearchParams): PageUrlState<F>
  /** `current` with this codec's params replaced by `state`'s, other params kept. */
  merge(current: URLSearchParams, state: PageUrlState<F>): URLSearchParams
  owns(name: string): boolean
}

function joinList(values: readonly string[]) {
  return values.map((value) => value.replaceAll("\\", "\\\\").replaceAll(",", "\\,")).join(",")
}

const LIST_SEPARATOR = ","

function splitList(text: string) {
  const values: string[] = []
  let current = ""
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index)
    if (char === "\\" && index + 1 < text.length) {
      current += text.charAt(++index)
    } else if (char === LIST_SEPARATOR) {
      values.push(current)
      current = ""
    } else current += char
  }
  values.push(current)
  return values.filter((value) => value !== "")
}

function dateText(value: DateInput | undefined) {
  if (value === undefined) return ""
  return value instanceof Date ? value.toISOString() : value.toString()
}

function parseNumber(text: string) {
  if (text.trim() === "") return undefined
  const value = Number(text)
  return Number.isFinite(value) ? value : undefined
}

function encodeField(field: FilterField, value: unknown): string | undefined {
  if (!isActiveValue(value)) return undefined
  switch (field.kind) {
    case "text":
      return String(value)
    case "options":
    case "remoteOption":
      if (!field.multiple) return String(value)
      return isStringArray(value) ? joinList(value) : undefined
    case "boolean":
      return String(value === true)
    case "number": {
      if (!isNumberFilter(value)) return undefined
      if (value.op === "between") return `${String(value.min)}..${String(value.max)}`
      return value.op === FilterOp.eq ? String(value.value) : `${value.op}:${String(value.value)}`
    }
    case "date":
      return isDateInput(value) ? dateText(value) : undefined
    case "dateRange": {
      if (!isRecord(value)) return undefined
      const { from, to } = value
      return `${dateText(isDateInput(from) ? from : undefined)}..${dateText(isDateInput(to) ? to : undefined)}`
    }
    default:
      return undefined
  }
}

function decodeNumber(text: string): NumberFilter | undefined {
  const range = text.split("..")
  if (range.length === 2) {
    const min = parseNumber(range[0] ?? "")
    const max = parseNumber(range[1] ?? "")
    return min === undefined || max === undefined ? undefined : { op: "between", min, max }
  }
  const match = /^([a-z]+):(.*)$/.exec(text)
  if (match) {
    const op = match[1] ?? ""
    const value = parseNumber(match[2] ?? "")
    return isNumberOp(op) && value !== undefined ? { op, value } : undefined
  }
  const value = parseNumber(text)
  return value === undefined ? undefined : { op: "eq", value }
}

// Security: a URL is input from anyone, so anything that doesn't fit the field is dropped.
function decodeField(field: FilterField, text: string): unknown {
  switch (field.kind) {
    case "text":
      return text === "" ? undefined : text
    case "options": {
      const known = new Set(field.options.map((option) => option.value))
      if (!field.multiple) return known.has(text) ? text : undefined
      const values = splitList(text).filter((value) => known.has(value))
      return values.length === 0 ? undefined : values
    }
    case "remoteOption": {
      if (!field.multiple) return text === "" ? undefined : text
      const values = splitList(text)
      return values.length === 0 ? undefined : values
    }
    case "boolean":
      return text === "true" ? true : text === "false" ? false : undefined
    case "number":
      return decodeNumber(text)
    case "date":
      return text === "" ? undefined : text
    case "dateRange": {
      const parts = text.split("..")
      if (parts.length !== 2) return undefined
      const range: DateRange = {}
      if (parts[0]) range.from = parts[0]
      if (parts[1]) range.to = parts[1]
      return isActiveValue(range) ? range : undefined
    }
    default:
      return undefined
  }
}

function base64UrlEncode(text: string) {
  let binary = ""
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCodePoint(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
}

function base64UrlDecode(text: string) {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"))
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0))
}

/**
 * Reads and writes a table's state as readable params (`?status=open,closed&created=2026-01-01..2026-02-01&q=…
 * &page=2&size=50&sort=name.asc`), or in the `grammar`'s (`offset=50&limit=25`, `sortField=name&sortOrder=asc`). A
 * filter with `or` groups (`$where`) goes in one encoded param instead. `decode(encode(state))` gives the state back.
 */
function createUrlCodec<S extends FilterSchema>(
  schema: S,
  options: UrlCodecOptions<FilterValues<S>> = {},
): UrlCodec<FilterValues<S>> {
  const grammar = options.grammar ?? {}
  const syntax = urlGrammarOf(grammar)
  const prefix = `${options.prefix ?? ""}${grammar.prefix ?? ""}`
  const name = (base: string) => `${prefix}${base}`
  const page = name(grammar.page?.name ?? options.pageParam ?? syntax.names.page)
  const size = name(grammar.page?.size ?? options.sizeParam ?? syntax.names.size)
  const sort = name(grammar.sort?.name ?? options.sortParam ?? syntax.names.sort)
  const order = name(grammar.sort?.order ?? syntax.names.order)
  const sortNames = { sort, order }
  const cursor = name(options.cursorParam ?? "cursor")
  const encoded = name(options.param ?? "f")
  const defaultSize = options.defaults?.size ?? 25
  const defaultSort = options.defaults?.sort ?? []
  const fields = Object.entries(schema)
  const custom: Readonly<Record<string, UrlParamGrammar | undefined>> = grammar.params ?? {}
  const searchKey = grammar.search === undefined ? undefined : searchFieldOf(schema)
  const fieldParam = (key: string) => name(custom[key]?.name ?? (key === searchKey ? grammar.search : undefined) ?? key)
  const reserved = [page, size, sort, ...(syntax.sortSyntax === UrlSortSyntax.pair ? [order] : []), cursor, encoded]
  for (const [key] of fields)
    if (reserved.includes(fieldParam(key))) throw new TypeError(`The filter "${key}" clashes with a paging param.`)
  const owned = new Set([...reserved, ...fields.map(([key]) => fieldParam(key))])

  const writeField = (params: URLSearchParams, key: string, field: FilterField, value: unknown) => {
    const param = custom[key]
    if (!param?.encode) {
      const text = encodeField(field, value)
      if (text !== undefined) params.set(fieldParam(key), text)
      return
    }
    if (!isActiveValue(value)) return
    const written = param.encode(value)
    for (const text of typeof written === "string" ? [written] : (written ?? [])) params.append(fieldParam(key), text)
  }

  const readField = (params: URLSearchParams, key: string, field: FilterField): unknown => {
    const values = params.getAll(fieldParam(key))
    if (values.length === 0) return undefined
    const param = custom[key]
    return param?.decode ? param.decode(values) : decodeField(field, values[0] ?? "")
  }

  const encode = (state: PageUrlState<FilterValues<S>>) => {
    const params = new URLSearchParams()
    const values = state.filter as Record<string, unknown>
    if (options.format === "encoded" || hasGroups(state.filter.$where)) {
      const active = Object.fromEntries(
        Object.entries(values).filter(([key, value]) => key === "$where" || isActiveValue(value)),
      )
      if (Object.keys(active).length > 0) params.set(encoded, base64UrlEncode(JSON.stringify(active)))
    } else {
      for (const [key, field] of fields) writeField(params, key, field, values[key])
      if (state.filter.$where) params.set(encoded, base64UrlEncode(JSON.stringify({ $where: state.filter.$where })))
    }
    const sortEntries = syntax.sortEntries(state.sort, sortNames)
    const cleared: [string, string][] = [[sort, ""]]
    const defaultEntries = syntax.sortEntries(defaultSort, sortNames)
    if (String(new URLSearchParams(sortEntries)) !== String(new URLSearchParams(defaultEntries)))
      for (const [key, value] of sortEntries.length === 0 ? cleared : sortEntries) params.append(key, value)
    if (state.page > 1) params.set(page, syntax.encodePage(state.page, state.size))
    if (state.size !== defaultSize) params.set(size, String(state.size))
    if (state.cursor) params.set(cursor, state.cursor)
    return params
  }

  const decodeEncoded = (text: string): Record<string, unknown> => {
    try {
      const parsed = JSON.parse(base64UrlDecode(text)) as unknown
      if (!isRecord(parsed) || Array.isArray(parsed)) return {}
      const filter: Record<string, unknown> = {}
      for (const [key, field] of fields) {
        const value = parsed[key]
        const written = encodeField(field, value)
        const decoded = written === undefined ? undefined : decodeField(field, written)
        if (decoded !== undefined) filter[key] = decoded
      }
      const where = parsed.$where
      if (typeof where === "object" && where !== null) filter.$where = where
      return filter
    } catch {
      return {}
    }
  }

  const decode = (params: URLSearchParams): PageUrlState<FilterValues<S>> => {
    const filter: Record<string, unknown> = {}
    for (const [key, field] of fields) {
      const value = readField(params, key, field)
      if (value !== undefined) filter[key] = value
    }
    const packed = params.get(encoded)
    if (packed !== null) Object.assign(filter, decodeEncoded(packed))
    const sizeNumber = Number(params.get(size) ?? String(defaultSize))
    const pageSize = Number.isInteger(sizeNumber) && sizeNumber > 0 ? sizeNumber : defaultSize
    const state: PageUrlState<FilterValues<S>> = {
      // Workaround: each value was decoded by its own field of `S` above; TypeScript can't relate a key loop to the mapped type.
      filter: assumeType<FilterValues<S>>(filter),
      sort: syntax.readSort(params, sortNames) ?? [...defaultSort],
      page: syntax.decodePage(params.get(page), pageSize) ?? 1,
      size: pageSize,
    }
    const at = params.get(cursor)
    if (at !== null && at !== "") state.cursor = at
    return state
  }

  return {
    encode,
    decode,
    merge(current, state) {
      const next = new URLSearchParams()
      for (const [key, value] of current) if (!owned.has(key)) next.append(key, value)
      for (const [key, value] of encode(state)) next.append(key, value)
      return next
    },
    owns: (param) => owned.has(param),
  }
}

export { createUrlCodec }
export type { PageUrlState, UrlCodec, UrlCodecOptions }
