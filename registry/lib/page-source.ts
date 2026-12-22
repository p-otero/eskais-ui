import { assumeType, stringOf } from "@/lib/narrow"

export const SortDirection = {
  asc: "asc",
  desc: "desc",
} as const
export type SortDirection = (typeof SortDirection)[keyof typeof SortDirection]

type SortSpec = { field: string; direction: SortDirection }

type PagePosition = { page: number } | { cursor: string | null; direction: "forward" | "backward" }

type PageRequest<F> = {
  filter: F
  sort: readonly SortSpec[]
  size: number
  position: PagePosition
}

type PageResult<T> = {
  items: T[]
  total?: number
  totalEstimate?: number
  hasMore?: boolean
  hasPrevious?: boolean
  nextCursor?: string | null
  prevCursor?: string | null
  /** What the answer says over every row that matches: a total, slots in use. */
  summary?: unknown
}

type SourceContext = { signal: AbortSignal }

/** How a source moves through its rows: by page number or by cursor. */
export const SourcePosition = {
  page: "page",
  cursor: "cursor",
} as const
export type SourcePosition = (typeof SourcePosition)[keyof typeof SourcePosition]

/** What a source can say about the size of its result: an exact count, an estimate or nothing. */
export const TotalKind = {
  exact: "exact",
  estimate: "estimate",
  none: "none",
} as const
export type TotalKind = (typeof TotalKind)[keyof typeof TotalKind]

type SourceCapabilities = {
  position: SourcePosition
  total?: TotalKind
  maxPageSize?: number
}

type PageSource<T, F = unknown> = {
  /** The query key prefix: every query of this source starts with it, so invalidating it refreshes them all. */
  key: readonly unknown[]
  getId(item: T): string
  capabilities: SourceCapabilities
  fetchPage(request: PageRequest<F>, context: SourceContext): Promise<PageResult<T>>
  /** A count of its own, run as a separate query that never holds back the rows. */
  fetchTotal?(filter: F, context: SourceContext): Promise<number>
}

export const Navigation = {
  pages: "pages",
  prevNext: "prev-next",
  loadMore: "load-more",
  infinite: "infinite",
} as const
export type Navigation = (typeof Navigation)[keyof typeof Navigation]
/** A navigation, or `auto` to pick one from what the source can do. */
export const NavigationMode = { ...Navigation, auto: "auto" } as const
export type NavigationMode = (typeof NavigationMode)[keyof typeof NavigationMode]

/** What the source said about the size of the result: exact, estimated or unknown. */
type TotalInfo =
  | { kind: typeof TotalKind.exact; value: number }
  | { kind: typeof TotalKind.estimate; value: number }
  | { kind: typeof TotalKind.none }

function isPagePosition(position: PagePosition): position is { page: number } {
  return "page" in position
}

function totalOf(result: PageResult<unknown> | undefined, counted?: number): TotalInfo {
  if (result?.total !== undefined && Number.isFinite(result.total)) return { kind: "exact", value: result.total }
  if (counted !== undefined && Number.isFinite(counted)) return { kind: "exact", value: counted }
  if (result?.totalEstimate !== undefined && Number.isFinite(result.totalEstimate))
    return { kind: "estimate", value: result.totalEstimate }
  return { kind: "none" }
}

/**
 * `"auto"` follows what the source gives: page numbers with an exact total, previous and next with an estimate or
 * only `hasMore`, and load more for a cursor. Before the first result it goes by the declared capabilities.
 */
function resolveNavigation(
  capabilities: SourceCapabilities,
  mode: NavigationMode = NavigationMode.auto,
  total: TotalInfo = { kind: "none" },
): Navigation {
  if (mode !== NavigationMode.auto) return mode
  if (capabilities.position === SourcePosition.cursor) return "load-more"
  if (total.kind === TotalKind.exact) return "pages"
  if (total.kind === TotalKind.none && capabilities.total === TotalKind.exact) return "pages"
  return "prev-next"
}

function pageCountOf(total: number, size: number) {
  return size > 0 ? Math.max(1, Math.ceil(total / size)) : 1
}

/** Caps a page size at the source's `maxPageSize` and keeps it a positive integer. */
function capPageSize(size: number, capabilities: SourceCapabilities) {
  const whole = Number.isFinite(size) ? Math.max(1, Math.trunc(size)) : 1
  return capabilities.maxPageSize === undefined ? whole : Math.min(whole, capabilities.maxPageSize)
}

function capPageSizes(sizes: readonly number[], capabilities: SourceCapabilities) {
  return [...new Set(sizes.map((size) => capPageSize(size, capabilities)))].toSorted((a, b) => a - b)
}

type PageRange = {
  from: number
  to: number
  total: TotalInfo
  /** The page shown, 1-based. */
  page?: number
  /** How many pages there are, when the total is exact. */
  pageCount?: number
}

type PageStatusLabels = {
  /**
   * "Showing 21–40 of 312", "Showing 21–40 of about 300" or "Showing 21–40", with the numbers in `locale` (the
   * page's language in the components, from `useLocale`).
   */
  range: (range: PageRange, locale?: string) => string
  /** "Page 2 of 16", or "Page 2" without an exact total: the footer's status with `footer={ServerDataTableFooter.page}`. */
  pageOf: (range: PageRange, locale?: string) => string
  empty: string
  loading: string
}

const numberFormats = new Map<string, Intl.NumberFormat>()

/** A number in `locale` (the runtime's default when undefined), with one cached `Intl.NumberFormat` per locale. */
function formatCount(value: number, locale?: string) {
  const key = locale ?? ""
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat(locale)
    numberFormats.set(key, format)
  }
  return format.format(value)
}

const pageStatusLabels: PageStatusLabels = {
  range: ({ from, to, total }, locale) => {
    const shown = `Showing ${formatCount(from, locale)}–${formatCount(to, locale)}`
    if (total.kind === TotalKind.exact) return `${shown} of ${formatCount(total.value, locale)}`
    if (total.kind === TotalKind.estimate) return `${shown} of about ${formatCount(total.value, locale)}`
    return shown
  },
  pageOf: ({ page = 1, pageCount }, locale) => {
    const current = `Page ${formatCount(page, locale)}`
    return pageCount === undefined ? current : `${current} of ${formatCount(pageCount, locale)}`
  },
  empty: "No results",
  loading: "Loading…",
}

/**
 * The first and last row shown, 1-based, and the page, for the live region. `offset` is how many rows come before the
 * page; `size` the page size, which the page number and count need (without it the range is page 1 of 1).
 */
function pageRange(offset: number, count: number, total: TotalInfo, size = offset + count): PageRange | undefined {
  if (count === 0) return undefined
  const perPage = Math.max(1, size)
  const page = Math.floor(offset / perPage) + 1
  const pageCount = total.kind === TotalKind.exact ? Math.max(page, pageCountOf(total.value, perPage)) : undefined
  return { from: offset + 1, to: offset + count, total, page, ...(pageCount === undefined ? {} : { pageCount }) }
}

type ParamValue = string | number | boolean | null | undefined
type ParamsInit =
  | URLSearchParams
  | Iterable<readonly [string, string]>
  | Readonly<Record<string, ParamValue | readonly ParamValue[]>>

function appendParams(target: URLSearchParams, init: ParamsInit | undefined) {
  if (init === undefined) return target
  const entries: Iterable<readonly [string, unknown]> =
    init instanceof URLSearchParams || Symbol.iterator in init
      ? (init as Iterable<readonly [string, string]>)
      : Object.entries(init)
  for (const [name, value] of entries) {
    for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
      if (item === undefined || item === null) continue
      target.append(name, stringOf(item))
    }
  }
  return target
}

/**
 * How sort goes on the wire: `comma` repeats `sort=name,asc` (Spring), `dot` writes `sort=name.asc,id.desc`, `sign`
 * writes `sort=name,-id` (JSON:API), `pair` writes `sortField=name&sortOrder=asc`, the field and its direction in two
 * params, for the first column only unless `sortRepeat` writes a pair per column.
 */
const SortStyle = { comma: "comma", dot: "dot", sign: "sign", pair: "pair" } as const
type SortStyle =
  | (typeof SortStyle)[keyof typeof SortStyle]
  | ((sort: readonly SortSpec[], params: URLSearchParams) => void)

/** How a direction is written with `SortStyle.pair`: `{ asc: "ASC", desc: "DESC" }`. */
type SortWords = Readonly<Record<SortDirection, string>>

type SortWriteOptions = {
  /** `SortStyle.pair`'s direction param. Default `sortOrder`. */
  orderParam?: string
  /** `SortStyle.pair`'s direction words. Default `asc` and `desc`. */
  sortDirections?: SortWords
  /** A field and direction pair per column with `SortStyle.pair`, and one param per column with `dot` and `sign`. */
  sortRepeat?: boolean
}

/**
 * `number`: the page's number and size, `page=2&size=25`. `offset`: the rows to skip and the most to return,
 * `offset=25&limit=25`.
 */
const PageStyle = { number: "number", offset: "offset" } as const
type PageStyle = (typeof PageStyle)[keyof typeof PageStyle]

const sortWords: SortWords = { asc: "asc", desc: "desc" }

/** `SortStyle.pair`'s params in order: `[["sortField", "name"], ["sortOrder", "asc"]]`, every column with `repeat`. */
function sortPairEntries(
  sort: readonly SortSpec[],
  names: { sort: string; order: string },
  words: SortWords = sortWords,
  repeat = false,
): [string, string][] {
  return (repeat ? sort : sort.slice(0, 1)).flatMap((spec): [string, string][] => [
    [names.sort, spec.field],
    [names.order, words[spec.direction]],
  ])
}

/** The sort param's default name: `sortField` with `SortStyle.pair`, `sort` otherwise. */
function sortParamOf(style: SortStyle | undefined) {
  return style === SortStyle.pair ? "sortField" : "sort"
}

function writeSort(
  params: URLSearchParams,
  sort: readonly SortSpec[],
  style: SortStyle = SortStyle.comma,
  name = sortParamOf(style),
  options: SortWriteOptions = {},
) {
  if (typeof style === "function") {
    style(sort, params)
    return
  }
  if (sort.length === 0) return
  if (style === SortStyle.pair) {
    const names = { sort: name, order: options.orderParam ?? "sortOrder" }
    for (const [param, value] of sortPairEntries(sort, names, options.sortDirections, options.sortRepeat))
      params.append(param, value)
    return
  }
  if (style === SortStyle.comma) {
    for (const spec of sort) params.append(name, `${spec.field},${spec.direction}`)
    return
  }
  const tokens = sort.map((spec) =>
    style === SortStyle.dot
      ? `${spec.field}.${spec.direction}`
      : spec.direction === SortDirection.desc
        ? `-${spec.field}`
        : spec.field,
  )
  if (options.sortRepeat === true) for (const token of tokens) params.append(name, token)
  else params.set(name, tokens.join(","))
}

type CursorPosition = Exclude<PagePosition, { page: number }>

/** What an adapter hands your `request`: the query to send, and the request it came from. */
type RestCall<F> = {
  params: URLSearchParams
  /** `params` as a query string, without the `?`. */
  query: string
  request: PageRequest<F>
  signal: AbortSignal
}

type RestSourceOptions<T, F, Raw> = SortWriteOptions & {
  key: readonly unknown[]
  getId: (item: T) => string
  /** Sends the call: `fetch(\`/api/tasks?${call.query}\`, { signal: call.signal }).then(readJson)`. */
  request: (call: RestCall<F>) => Promise<Raw>
  /** The filter as query params, usually a serializer's output. */
  params?: (filter: F) => ParamsInit
  sortStyle?: SortStyle
  /** Default `sort`, and `sortField` with `SortStyle.pair`. */
  sortParam?: string
  maxPageSize?: number
  /** Whether responses carry an exact total. Default `"exact"`. */
  total?: SourceCapabilities["total"]
  fetchTotal?: (filter: F, context: SourceContext) => Promise<number>
}

type AdapterIdentity<T, F> = {
  key: readonly unknown[]
  getId: (item: T) => string
  fetchTotal?: (filter: F, context: SourceContext) => Promise<number>
}

function adapterSource<T, F>(
  identity: AdapterIdentity<T, F>,
  capabilities: SourceCapabilities,
  fetchPage: PageSource<T, F>["fetchPage"],
): PageSource<T, F> {
  return {
    key: identity.key,
    getId: identity.getId,
    capabilities,
    fetchPage,
    ...(identity.fetchTotal ? { fetchTotal: identity.fetchTotal } : {}),
  }
}

function restCallOf<F>(request: PageRequest<F>, context: SourceContext, params: URLSearchParams): RestCall<F> {
  return { params, query: params.toString(), request, signal: context.signal }
}

/** The 1-based page a request asks for; throws when it carries a cursor. */
function pageNumberOf<F>(request: PageRequest<F>) {
  if (!isPagePosition(request.position)) throw new TypeError("This source pages by number; it got a cursor.")
  return Math.max(1, Math.trunc(request.position.page))
}

/** The cursor a request asks for; throws when it carries a page number. */
function cursorPositionOf<F>(request: PageRequest<F>): CursorPosition {
  if (isPagePosition(request.position)) throw new TypeError("This source pages by cursor; it got a page number.")
  return request.position
}

/** A failed HTTP response. `status` is what DataProvider's retry reads: a 4xx is never retried. */
class HttpError extends Error {
  readonly status: number
  readonly response: Response | undefined

  constructor(status: number, message?: string, response?: Response) {
    super(message ?? `Request failed with status ${String(status)}`)
    this.name = "HttpError"
    this.status = status
    this.response = response
  }
}

/** Reads a response's JSON body, or throws an `HttpError` with its status. */
async function readJson<Raw>(response: Response): Promise<Raw> {
  if (!response.ok) throw new HttpError(response.status, response.statusText || undefined, response)
  const body: unknown = await response.json()
  // Workaround: the caller names the body's shape; a JSON body can't be checked against a type it only knows by name.
  return assumeType<Raw>(body)
}

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError")
}

export {
  abortError,
  adapterSource,
  appendParams,
  capPageSize,
  capPageSizes,
  cursorPositionOf,
  formatCount,
  HttpError,
  isPagePosition,
  pageCountOf,
  pageNumberOf,
  pageRange,
  pageStatusLabels,
  PageStyle,
  readJson,
  resolveNavigation,
  restCallOf,
  SortStyle,
  sortPairEntries,
  sortParamOf,
  totalOf,
  writeSort,
}
export type {
  AdapterIdentity,
  CursorPosition,
  PagePosition,
  PageRange,
  PageRequest,
  PageResult,
  PageSource,
  PageStatusLabels,
  ParamsInit,
  ParamValue,
  RestCall,
  RestSourceOptions,
  SortSpec,
  SortWords,
  SortWriteOptions,
  SourceCapabilities,
  SourceContext,
  TotalInfo,
}
