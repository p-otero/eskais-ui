import { warnDroppedAuthorization } from "../core/development.ts"
import type { Backend } from "../backend/backend.ts"
import { CursorDirection } from "../core/constants.ts"
import { isPagePosition, type CallContext, type Page, type Query } from "../core/contracts.ts"
import { ServiceFailure, toServiceError } from "../core/errors.ts"
import { isBoolean, isRecord, isString } from "../core/guards.ts"
import { errorParserOf, readHttpFailure, type ErrorFormat, type ErrorParser } from "../errors/formats.ts"
import type { AnyTenant } from "../tenant/tenant.ts"
import { HttpMethod } from "./http-method.ts"
import { rowKeys, rowsOf, totalOf } from "./page-shapes.ts"
import { tenantRoute } from "./tenant-transport.ts"

/** How a REST adapter reaches the backend: the same in `restAuditSink`, `restViews` and the feeds. */
export type RestClientOptions = {
  /** The app's backend client: its `baseUrl`, headers, credentials and error reading. `fetch` goes unused with one. */
  backend?: Backend | undefined
  fetch?: typeof fetch | undefined
  /** Sent with every call, but `Authorization`: that is the app's token's (`defineApp({ token })`) alone. */
  headers?: ((context: CallContext) => Record<string, string> | Promise<Record<string, string>>) | undefined
  /** How the backend writes errors: `ErrorFormat.auto` by default. */
  errorFormat?: ErrorFormat | ErrorParser | undefined
  /**
   * The app's `defineTenant(…)`: each request carries the session's tenant as its `send` says, and one without an
   * active tenant fails as forbidden before it leaves.
   */
  tenant?: Pick<AnyTenant, "send"> | undefined
}

/** How a feed under one record (its revisions, its messages) reaches the backend, and how it pages. */
export type RestFeedOptions = RestClientOptions & {
  /** Reads by cursor (`nextCursor`) rather than by page number. */
  cursor?: boolean
  /** Default 1. */
  pageBase?: 0 | 1
  params?: { page?: string; size?: string; cursor?: string }
}

/** A JSON caller with the session's token and tenant; a failed status rejects with a `ServiceFailure`. */
export function restClient(options: RestClientOptions) {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const parse = errorParserOf(options.errorFormat)
  const route = tenantRoute(options.tenant, "", {})

  return async function call(method: HttpMethod, url: string, context: CallContext, body?: unknown): Promise<unknown> {
    const headers = new Headers({ accept: "application/json" })
    if (body !== undefined) headers.set("content-type", "application/json")
    for (const [name, value] of Object.entries((await options.headers?.(context)) ?? {})) headers.set(name, value)
    if (headers.has("authorization")) warnDroppedAuthorization(`restClient(${url})`)
    headers.delete("authorization")
    const token = await context.session?.token?.()
    if (token !== undefined) headers.set("authorization", `Bearer ${token}`)
    if (context.idempotencyKey !== undefined && !headers.has("idempotency-key"))
      headers.set("idempotency-key", context.idempotencyKey)
    const target = route.send(url, headers, context)
    if (options.backend) {
      const request = { method, headers: Object.fromEntries(headers.entries()), signal: context.signal }
      return options.backend.request(target, body === undefined ? request : { ...request, body })
    }
    let response: Response
    try {
      response = await send(target, {
        method,
        headers,
        signal: context.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw new ServiceFailure(parse(await readHttpFailure(response)))
    const text = await response.text()
    return text === "" ? undefined : JSON.parse(text)
  }
}

/** A base as an adapter was given it, without its last slash. */
export const restBase = (base: string) => base.replace(/\/$/u, "")

/** `url` with the parameters that have a value. */
export function withQuery(url: string, params: URLSearchParams): string {
  const text = params.toString()
  return text === "" ? url : `${url}${url.includes("?") ? "&" : "?"}${text}`
}

/** A page of a feed: the shapes a list has, or its rows under one of `lists`. */
export function feedPageOf(raw: unknown, lists: readonly string[]): Page<unknown> {
  if (Array.isArray(raw)) return { items: raw }
  if (!isRecord(raw)) return { items: [] }
  const total = totalOf(raw)
  return {
    items: rowsOf(raw, [...rowKeys, ...lists]),
    ...(total === undefined ? {} : { total }),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
  }
}

/** A JSON caller for a feed's options: `GET` with the page in the query, `POST` with a JSON body. */
export function restFeed(options: RestFeedOptions) {
  const names = { page: "page", size: "size", cursor: "cursor", ...options.params }
  const pageBase = options.pageBase ?? 1
  const call = restClient(options)

  function pageUrl(url: string, query: Pick<Query, "size" | "position">) {
    const params = new URLSearchParams()
    params.set(names.size, String(query.size))
    if (isPagePosition(query.position)) params.set(names.page, String(query.position.page - 1 + pageBase))
    else if (query.position.cursor !== null && query.position.direction === CursorDirection.forward)
      params.set(names.cursor, query.position.cursor)
    return withQuery(url, params)
  }

  return {
    cursor: options.cursor === true,
    /** `GET url` as it is, with no page in the query. */
    read: (url: string, context: CallContext) => call(HttpMethod.get, url, context),
    get: (url: string, query: Pick<Query, "size" | "position">, context: CallContext) =>
      call(HttpMethod.get, pageUrl(url, query), context),
    post: (url: string, body: unknown, context: CallContext) => call(HttpMethod.post, url, context, body),
  }
}
