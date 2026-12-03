import { assumeType } from "./assume.ts"
import {
  CursorDirection,
  PagePositionKind,
  ServiceErrorKind,
  TargetKind,
  TotalKind,
  VersionRead,
  VersionSend,
  type SortDirection,
} from "./constants.ts"
import {
  isPagePosition,
  type CallContext,
  type Page,
  type Query,
  type ResourceService,
  type Target,
  type Version,
} from "./contracts.ts"
import { problemDetailError, ServiceFailure, serviceError, toServiceError } from "./errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "./guards.ts"
import { valueAt } from "./memory-query.ts"

export const HttpMethod = { get: "GET", post: "POST", put: "PUT", patch: "PATCH", delete: "DELETE" } as const
export type HttpMethod = (typeof HttpMethod)[keyof typeof HttpMethod]

export type RestServiceOptions<T, F> = {
  /** `fetch` by default; pass one with your base URL, credentials or interceptors. */
  fetch?: typeof fetch
  /** Headers for every call; `session.token()` becomes `Authorization: Bearer …` unless you set it. */
  headers?: (context: CallContext) => Record<string, string> | Promise<Record<string, string>>
  /** Pages by number (`page`, default) or opaque cursor. */
  position?: PagePositionKind
  /** The first page's number: 1 (default) or 0. */
  pageBase?: 0 | 1
  params?: { page?: string; size?: string; sort?: string; search?: string; cursor?: string; before?: string }
  /** The filter as query params; each key as itself by default, lists repeated, objects as JSON. */
  filterParams?: (filter: F) => Record<string, unknown>
  /** `sort=name,asc` repeated (default, Spring) or `sort=name.asc,id.desc`. */
  sortStyle?: (field: string, direction: SortDirection) => string
  /** Reads a list response; `{ items, total, hasMore, nextCursor }` (or a bare array) by default. */
  read?: (raw: unknown, response: Response) => Page<T>
  /** `PATCH` (default) or `PUT` for updates. */
  updateMethod?: typeof HttpMethod.patch | typeof HttpMethod.put
  /** Versions for conflicts: read from the ETag or a field, sent as `If-Match` or in the body. */
  version?: { read: VersionRead; send: VersionSend; field?: string }
  /** Whether list responses carry a total. Default `exact`. */
  total?: TotalKind
  maxPageSize?: number
  /** Sends bulk removes and restores as `DELETE /x?…` with the filter, not one call per id. */
  bulkByQuery?: boolean
  /** Has `POST /x/restore` with `{ ids }`. */
  restore?: boolean
}

function defaultRead<T>(raw: unknown): Page<T> {
  // Workaround: a REST body is JSON the server promises to be rows of `T`; nothing here can check it.
  if (Array.isArray(raw)) return { items: assumeType<T[]>(raw) }
  if (!isRecord(raw)) return { items: [] }
  const items = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.data)
      ? raw.data
      : Array.isArray(raw.content)
        ? raw.content
        : []
  return {
    // Workaround: as above, the rows of a JSON body can't be checked against `T` here.
    items: assumeType<T[]>(items),
    ...(isNumber(raw.total) ? { total: raw.total } : isNumber(raw.totalElements) ? { total: raw.totalElements } : {}),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
    ...(isString(raw.prevCursor) || raw.prevCursor === null ? { prevCursor: raw.prevCursor } : {}),
  }
}

async function json(response: Response): Promise<unknown> {
  const raw = await response.text()
  return raw === "" ? undefined : JSON.parse(raw)
}

function appendValue(params: URLSearchParams, name: string, value: unknown) {
  if (value === undefined || value === null || value === "") return
  if (Array.isArray(value)) {
    for (const entry of value) appendValue(params, name, entry)
    return
  }
  params.append(name, isRecord(value) ? JSON.stringify(value) : String(value))
}

/**
 * A REST backend: `GET /x?page=&size=&sort=`, `GET /x/:id`, `POST /x`, `PATCH /x/:id` and `DELETE /x/:id`. Errors
 * (RFC 9457 `ProblemDetail`, Spring validation, JSON:API) become `ServiceError`s with their fields.
 */
export function restService<T, Id = string, F = Record<string, unknown>>(
  base: string,
  options: RestServiceOptions<T, F> = {},
): ResourceService<T, Id, F> {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const names = {
    page: "page",
    size: "size",
    sort: "sort",
    search: "q",
    cursor: "cursor",
    before: "before",
    ...options.params,
  }
  const pageBase = options.pageBase ?? 1
  const etags = new WeakMap<object, string>()
  const url = (path = "", params?: URLSearchParams) => {
    const query = params?.toString() ?? ""
    return `${base.replace(/\/$/u, "")}${path}${query === "" ? "" : `?${query}`}`
  }
  const itemPath = (id: Id) => `/${encodeURIComponent(String(id))}`

  async function call(
    method: HttpMethod,
    path: string,
    context: CallContext,
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    const headers: Record<string, string> = {
      accept: "application/json",
      ...(await options.headers?.(context)),
      ...extra,
    }
    const token = await context.session?.token?.()
    if (token !== undefined && headers.authorization === undefined) headers.authorization = `Bearer ${token}`
    if (body !== undefined) headers["content-type"] = "application/json"
    let response: Response
    try {
      response = await send(path, {
        method,
        headers,
        signal: context.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw await problemDetailError(response)
    return response
  }

  async function readRow(response: Response): Promise<T> {
    const row = await json(response)
    const etag = response.headers.get("etag")
    if (etag !== null && isRecord(row)) etags.set(row, etag)
    // Workaround: the server answers with the row as JSON; nothing here can check it against `T`.
    return assumeType<T>(row)
  }

  function listParams(query: Query<F>) {
    const params = new URLSearchParams()
    const filter = options.filterParams
      ? options.filterParams(query.filter)
      : isRecord(query.filter)
        ? query.filter
        : {}
    for (const [name, value] of Object.entries(filter)) appendValue(params, name, value)
    if (query.search !== undefined && query.search !== "") params.set(names.search, query.search)
    for (const spec of query.sort)
      params.append(
        names.sort,
        options.sortStyle ? options.sortStyle(spec.field, spec.direction) : `${spec.field},${spec.direction}`,
      )
    params.set(names.size, String(query.size))
    if (isPagePosition(query.position)) params.set(names.page, String(query.position.page - 1 + pageBase))
    else if (query.position.cursor !== null)
      params.set(
        query.position.direction === CursorDirection.backward ? names.before : names.cursor,
        query.position.cursor,
      )
    return params
  }

  function targetParams(target: Target<Id, F>) {
    if (target.kind === TargetKind.ids) return undefined
    const params = new URLSearchParams()
    const filter = options.filterParams
      ? options.filterParams(target.filter)
      : isRecord(target.filter)
        ? target.filter
        : {}
    for (const [name, value] of Object.entries(filter)) appendValue(params, name, value)
    if (target.search !== undefined) params.set(names.search, target.search)
    for (const id of target.except) params.append("except", String(id))
    return params
  }

  const versionOf = (row: T): Version | undefined => {
    if (!options.version) return undefined
    if (options.version.read === VersionRead.etag) return isRecord(row) ? etags.get(row) : undefined
    const value = valueAt(row, options.version.field ?? "version")
    return isString(value) || isNumber(value) ? value : undefined
  }

  const service: ResourceService<T, Id, F> = {
    capabilities: {
      position: options.position ?? PagePositionKind.page,
      total: options.total ?? TotalKind.exact,
      ...(options.maxPageSize === undefined ? {} : { maxPageSize: options.maxPageSize }),
      ...(options.version ? { versioned: true } : {}),
      ...(options.bulkByQuery === true ? { bulkByQuery: true } : {}),
      ...(options.restore === true ? { restore: true } : {}),
    },
    async list(query, context) {
      const response = await call(HttpMethod.get, url("", listParams(query)), context)
      const raw = await json(response)
      return options.read ? options.read(raw, response) : defaultRead<T>(raw)
    },
    async get(id, context) {
      return readRow(await call(HttpMethod.get, url(itemPath(id)), context))
    },
    async create(input, context) {
      return readRow(await call(HttpMethod.post, url(), context, input))
    },
    async update(id, patch, context) {
      const version = context.version
      const headers: Record<string, string> = {}
      let body: unknown = patch
      if (options.version && version !== undefined) {
        if (options.version.send === VersionSend.ifMatch) headers["if-match"] = String(version)
        else body = { ...(isRecord(patch) ? patch : {}), [options.version.field ?? "version"]: version }
      }
      return readRow(await call(options.updateMethod ?? HttpMethod.patch, url(itemPath(id)), context, body, headers))
    },
    async remove(target, context) {
      if (target.kind === TargetKind.ids) {
        await Promise.all(target.ids.map((id) => call(HttpMethod.delete, url(itemPath(id)), context)))
        return
      }
      if (options.bulkByQuery !== true)
        throw new ServiceFailure(serviceError(ServiceErrorKind.validation, "This service removes by id only."))
      await call(HttpMethod.delete, url("", targetParams(target)), context)
    },
    async restore(target, context) {
      if (target.kind === TargetKind.ids) await call(HttpMethod.post, url("/restore"), context, { ids: target.ids })
      else await call(HttpMethod.post, url("/restore", targetParams(target)), context)
    },
    versionOf,
  }
  return service
}
