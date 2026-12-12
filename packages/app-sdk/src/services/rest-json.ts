import type { Backend } from "../backend/backend.ts"
import { CursorDirection } from "../core/constants.ts"
import { isPagePosition, type CallContext, type Page, type Query } from "../core/contracts.ts"
import { problemDetailError, ServiceFailure, toServiceError } from "../core/errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"

/** How a feed under one record (its revisions, its messages) reaches the backend. */
export type RestFeedOptions = {
  /** The app's backend client: its `baseUrl`, headers and credentials, and its error reading. */
  backend?: Backend
  fetch?: typeof fetch
  /** Sent with every call; `session.token()` goes as `Authorization: Bearer …` unless set here. */
  headers?: (context: CallContext) => Record<string, string> | Promise<Record<string, string>>
  /** Reads by cursor (`nextCursor`) rather than by page number. */
  cursor?: boolean
  /** Default 1. */
  pageBase?: 0 | 1
  params?: { page?: string; size?: string; cursor?: string }
}

/** A page of a feed: an array, or `{ <lists>, total | totalElements, hasMore, nextCursor }`. */
export function feedPageOf(raw: unknown, lists: readonly string[]): Page<unknown> {
  if (Array.isArray(raw)) return { items: raw }
  if (!isRecord(raw)) return { items: [] }
  const items = ["items", "content", "data", ...lists].map((key) => raw[key]).find(Array.isArray) ?? []
  const total = [raw.total, raw.totalElements].find(isNumber)
  return {
    items,
    ...(total === undefined ? {} : { total }),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
  }
}

/** A JSON caller for a feed's options: `GET` with the page in the query, `POST` with a JSON body. */
export function restFeed(options: RestFeedOptions) {
  const names = { page: "page", size: "size", cursor: "cursor", ...options.params }
  const pageBase = options.pageBase ?? 1
  const send = options.fetch ?? ((input, init) => fetch(input, init))

  async function headersFor(context: CallContext, json: boolean) {
    const headers = new Headers({ accept: "application/json" })
    if (json) headers.set("content-type", "application/json")
    for (const [name, value] of Object.entries((await options.headers?.(context)) ?? {})) headers.set(name, value)
    const token = await context.session?.token?.()
    if (token !== undefined && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`)
    if (context.idempotencyKey !== undefined && !headers.has("idempotency-key"))
      headers.set("idempotency-key", context.idempotencyKey)
    return headers
  }

  async function call(url: string, context: CallContext, sent?: { body: unknown }): Promise<unknown> {
    const json = sent !== undefined
    const headers = await headersFor(context, json)
    if (options.backend) {
      const request = { headers: Object.fromEntries(headers.entries()), signal: context.signal }
      return json ? options.backend.post(url, sent.body, request) : options.backend.get(url, request)
    }
    let response: Response
    try {
      response = await send(url, {
        method: json ? "POST" : "GET",
        headers,
        signal: context.signal,
        ...(json ? { body: JSON.stringify(sent.body) } : {}),
      })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw await problemDetailError(response)
    const text = await response.text()
    return text === "" ? undefined : JSON.parse(text)
  }

  function pageUrl(url: string, query: Pick<Query, "size" | "position">) {
    const params = new URLSearchParams()
    params.set(names.size, String(query.size))
    if (isPagePosition(query.position)) params.set(names.page, String(query.position.page - 1 + pageBase))
    else if (query.position.cursor !== null && query.position.direction === CursorDirection.forward)
      params.set(names.cursor, query.position.cursor)
    const text = params.toString()
    return text === "" ? url : `${url}${url.includes("?") ? "&" : "?"}${text}`
  }

  return {
    cursor: options.cursor === true,
    /** `GET url` as it is, with no page in the query. */
    read: (url: string, context: CallContext) => call(url, context),
    get: (url: string, query: Pick<Query, "size" | "position">, context: CallContext) =>
      call(pageUrl(url, query), context),
    post: (url: string, body: unknown, context: CallContext) => call(url, context, { body }),
  }
}
