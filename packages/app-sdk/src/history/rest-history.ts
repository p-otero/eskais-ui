import { CursorDirection } from "../core/constants.ts"
import { isPagePosition, type CallContext, type Page } from "../core/contracts.ts"
import { problemDetailError, ServiceFailure, toServiceError } from "../core/errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import type { Backend } from "../backend/backend.ts"
import { revisionOf, type HistoryQuery, type HistorySource, type Revision } from "./history.ts"

export type RestHistoryOptions<T, Id> = {
  /** The record's revisions: `(id) => \`/api/orders/${id}/revisions\``. */
  url: (id: Id) => string
  /**
   * One revision of the backend's shape as a `Revision`, or `undefined` to drop it. Default `revisionOf`, which reads
   * `{ id, at, actor, kind, reason, snapshot | changes }`.
   */
  map?: (raw: unknown) => Revision<T> | undefined
  /**
   * The answer's revisions and paging. Default: an array, or `{ items | content | data | revisions, total |
   * totalElements, hasMore, nextCursor }`.
   */
  read?: (raw: unknown) => Page<unknown>
  /** The app's backend client: its `baseUrl`, headers and credentials, and its error reading. */
  backend?: Backend
  fetch?: typeof fetch
  /** Sent with every read; `session.token()` goes as `Authorization: Bearer …` unless set here. */
  headers?: (context: CallContext) => Record<string, string> | Promise<Record<string, string>>
  /** Reads by cursor (`nextCursor`) rather than by page number. */
  cursor?: boolean
  /** Default 1. */
  pageBase?: 0 | 1
  params?: { page?: string; size?: string; cursor?: string }
  /** Paths never compared, besides `id`, `version` and the audit stamps. */
  ignore?: readonly string[]
}

function defaultRead(raw: unknown): Page<unknown> {
  if (Array.isArray(raw)) return { items: raw }
  if (!isRecord(raw)) return { items: [] }
  const items = [raw.items, raw.content, raw.data, raw.revisions].find(Array.isArray) ?? []
  const total = [raw.total, raw.totalElements].find(isNumber)
  return {
    items,
    ...(total === undefined ? {} : { total }),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
  }
}

function withQuery(url: string, params: URLSearchParams) {
  const text = params.toString()
  if (text === "") return url
  return `${url}${url.includes("?") ? "&" : "?"}${text}`
}

/**
 * A history source over HTTP: `GET url(id)?page=&size=` (or `?cursor=`), newest first. `map` translates any
 * backend's revision (a revision log, a change-log table, a third-party service) into a `Revision`.
 */
export function restHistory<T = unknown, Id = unknown>(options: RestHistoryOptions<T, Id>): HistorySource<T, Id> {
  const names = { page: "page", size: "size", cursor: "cursor", ...options.params }
  const pageBase = options.pageBase ?? 1
  const map = options.map ?? revisionOf<T>
  const read = options.read ?? defaultRead
  const send = options.fetch ?? ((input, init) => fetch(input, init))

  async function headersFor(context: CallContext) {
    const headers = new Headers({ accept: "application/json" })
    for (const [name, value] of Object.entries((await options.headers?.(context)) ?? {})) headers.set(name, value)
    const token = await context.session?.token?.()
    if (token !== undefined && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`)
    return headers
  }

  async function answer(url: string, context: CallContext): Promise<unknown> {
    const headers = await headersFor(context)
    if (options.backend)
      return options.backend.get(url, { headers: Object.fromEntries(headers.entries()), signal: context.signal })
    let response: Response
    try {
      response = await send(url, { method: "GET", headers, signal: context.signal })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw await problemDetailError(response)
    const text = await response.text()
    return text === "" ? undefined : JSON.parse(text)
  }

  function paramsOf(query: HistoryQuery) {
    const params = new URLSearchParams()
    params.set(names.size, String(query.size))
    if (isPagePosition(query.position)) params.set(names.page, String(query.position.page - 1 + pageBase))
    else if (query.position.cursor !== null && query.position.direction === CursorDirection.forward)
      params.set(names.cursor, query.position.cursor)
    return params
  }

  return {
    cursor: options.cursor === true,
    ...(options.ignore === undefined ? {} : { ignore: options.ignore }),
    async list(id, query, context) {
      const page = read(await answer(withQuery(options.url(id), paramsOf(query)), context))
      return { ...page, items: page.items.flatMap((raw) => map(raw) ?? []) }
    },
  }
}
