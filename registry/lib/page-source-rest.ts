import {
  adapterSource,
  appendParams,
  pageNumberOf,
  PageStyle,
  restCallOf,
  writeSort,
  type PageRequest,
  type PageResult,
  type PageSource,
  type RestSourceOptions,
  type SourceContext,
} from "@/lib/page-source"
import { assumeType, isRecord } from "@/lib/narrow"

function baseParams<T, F, Raw>(options: RestSourceOptions<T, F, Raw>, request: PageRequest<F>) {
  const params = appendParams(new URLSearchParams(), options.params?.(request.filter))
  writeSort(params, request.sort, options.sortStyle, options.sortParam, options)
  return params
}

function asResult<T>(raw: unknown, where: string): PageResult<T> {
  if (!isRecord(raw) || !Array.isArray(raw.items))
    throw new TypeError(`${where} expected { items, total? }; pass \`read\` to map your response.`)
  // Workaround: the envelope is checked above; its items are the server's, typed by the source's `T`.
  return assumeType<PageResult<T>>(raw)
}

function withPaging<T>(result: PageResult<T>, offset: number, size: number): PageResult<T> {
  const total = result.total ?? result.totalEstimate
  return {
    ...result,
    hasMore: result.hasMore ?? (total === undefined ? result.items.length >= size : offset + size < total),
    hasPrevious: result.hasPrevious ?? offset > 0,
  }
}

function rowsFollow(last: PageResult<unknown>, total: number | undefined, next: number) {
  return last.hasMore ?? (total !== undefined && next < total)
}

type PagedSourceOptions<T, F, Raw> = RestSourceOptions<T, F, Raw> & {
  /** `PageStyle.number` (default) sends `page` and `size`; `PageStyle.offset` sends `offset` and `limit`. */
  pageStyle?: PageStyle
  /** The first page's number on the wire, with `PageStyle.number`. Default 1. */
  base?: 0 | 1
  /** Default `page`, and `offset` with `PageStyle.offset`. */
  pageParam?: string
  /** Default `size`, and `limit` with `PageStyle.offset`. */
  sizeParam?: string
  /** Maps the response; by default it must be `{ items, total?, hasMore? }`. */
  read?: (raw: Raw, request: PageRequest<F>) => PageResult<T>
}

/**
 * `?page=2&size=25`, 1-based unless `base: 0`, or `?offset=25&limit=25` with `pageStyle: PageStyle.offset`. An offset
 * answer shorter than the limit while `hasMore` or the total says rows follow came from a backend's own cap, so the
 * rest of the page is asked for from where it stopped.
 */
function pagedSource<T, F = unknown, Raw = PageResult<T>>(options: PagedSourceOptions<T, F, Raw>): PageSource<T, F> {
  const byOffset = options.pageStyle === PageStyle.offset
  const { base = 1, pageParam = byOffset ? "offset" : "page", sizeParam = byOffset ? "limit" : "size" } = options

  const fetchRows = async (request: PageRequest<F>, context: SourceContext, position: string, size: number) => {
    const params = baseParams(options, request)
    params.set(pageParam, position)
    params.set(sizeParam, String(size))
    const raw = await options.request(restCallOf(request, context, params))
    return options.read ? options.read(raw, request) : asResult<T>(raw, "pagedSource")
  }

  return adapterSource(
    options,
    { position: "page", total: options.total ?? "exact", maxPageSize: options.maxPageSize },
    async (request, context) => {
      const page = pageNumberOf(request)
      const offset = (page - 1) * request.size
      if (!byOffset) {
        const result = await fetchRows(request, context, String(page - 1 + base), request.size)
        return withPaging(result, offset, request.size)
      }
      const first = await fetchRows(request, context, String(offset), request.size)
      const items = [...first.items]
      const fill = async (last: PageResult<T>): Promise<PageResult<T>> => {
        const next = offset + items.length
        if (last.items.length === 0 || items.length >= request.size) return last
        if (!rowsFollow(last, last.total ?? first.total, next)) return last
        const more = await fetchRows(request, context, String(next), request.size - items.length)
        items.push(...more.items)
        return fill(more)
      }
      const last = await fill(first)
      if (last === first) return withPaging(first, offset, request.size)
      const total = last.total ?? first.total
      const totalEstimate = last.totalEstimate ?? first.totalEstimate
      const merged: PageResult<T> = { ...first, ...last, hasMore: last.hasMore, items }
      if (total !== undefined) merged.total = total
      if (totalEstimate !== undefined) merged.totalEstimate = totalEstimate
      return withPaging(merged, offset, request.size)
    },
  )
}

type OffsetSourceOptions<T, F, Raw> = Omit<
  PagedSourceOptions<T, F, Raw>,
  "pageStyle" | "base" | "pageParam" | "sizeParam"
> & {
  /** Default `offset`. */
  offsetParam?: string
  /** Default `limit`. */
  limitParam?: string
}

/** `?offset=20&limit=20`: `pagedSource` with `pageStyle: PageStyle.offset`. */
function offsetSource<T, F = unknown, Raw = PageResult<T>>(options: OffsetSourceOptions<T, F, Raw>): PageSource<T, F> {
  const { offsetParam = "offset", limitParam = "limit", ...rest } = options
  return pagedSource({ ...rest, pageStyle: PageStyle.offset, pageParam: offsetParam, sizeParam: limitParam })
}

export { offsetSource, pagedSource }
export type { OffsetSourceOptions, PagedSourceOptions }
