import { warnDroppedAuthorization } from "../core/development.ts"
import { assumeType } from "../core/assume.ts"
import {
  CursorDirection,
  PagePositionKind,
  ServiceErrorKind,
  TargetKind,
  TotalKind,
  VersionRead,
  VersionSend,
  type SortDirection,
} from "../core/constants.ts"
import {
  isPagePosition,
  type CallContext,
  type CountContext,
  type Page,
  type Query,
  type WritableService,
  type Target,
  type Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError, type ServiceError } from "../core/errors.ts"
import { ifMatchValue, staleWrite, type VersionTransport } from "../concurrency/transport.ts"
import { errorParserOf, readHttpFailure, type ErrorFormat, type ErrorParser } from "../errors/formats.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { valueAt } from "./memory-query.ts"
import type { QueryCodec } from "../codec/query-codec.ts"
import { fillPath, hasPlaceholders, pathSegment, requestTemplate, type FilledPath } from "./path-template.ts"
import { BodyEncoding, filePaths, fileRefusal, multipartOf } from "./body-encoding.ts"
import { countOf, defaultRead, etagKey, json, promisedRows, throwIfAwaiting } from "./rest-read.ts"
import type { AnyTenant } from "../tenant/tenant.ts"
import { HttpMethod } from "./http-method.ts"
import { tenantRoute } from "./tenant-transport.ts"
import { aggregateParam, readAggregateResult, type AggregateQuery } from "../metric/aggregate.ts"

export { HttpMethod }

/**
 * A path per operation, over the service's base: a list read from a search endpoint, writes to the collection. A
 * `{name}` in a path, or in the base, is filled from the filter (list, count, a delete by query) or the body
 * (create) and leaves the query and the body: `"/api/projects/{projectId}/tasks"`.
 */
export type OperationPaths<Id, F = Record<string, unknown>, Create = unknown> = {
  list?: string | ((filter: F) => string)
  /** `GET` with the filter's parameters, answering a number, or `{ count }`, `{ total }`, `{ totalElements }` or `{ meta: { total } }`. */
  count?: string | ((filter: F) => string)
  create?: string | ((input: Create) => string)
  /**
   * A base the id is appended to (`/api/products` → `/api/products/7`), a path with `{id}` in it, or the record's
   * whole path.
   */
  get?: string | ((id: Id) => string)
  update?: string | ((id: Id) => string)
  remove?: string | ((id: Id) => string)
  /** Where `batch` reads `?ids=`: a base with a `{name}` has no filter to fill it from, so it needs its own path. */
  getMany?: string
  /** The whole path `restore` posts to (`/x/restore` by default); a restore by ids fills no `{name}`. */
  restore?: string
}

export type RestServiceOptions<T, F, Id = unknown, Create = Partial<T>> = {
  fetch?: typeof fetch
  /**
   * Each replaces the built-in header of the same name, whatever its case: a body's `Content-Type: application/json`
   * and a write's `Idempotency-Key`. Never `Authorization`: that is the app's token's (`defineApp({ token })`) alone.
   * `fetch` gets them as a `Headers`.
   */
  headers?: (context: CallContext) => Record<string, string> | Promise<Record<string, string>>
  position?: PagePositionKind
  /** Default 1. */
  pageBase?: 0 | 1
  /** `include` carries the relations to embed: `?include=customer,tags`. */
  params?: {
    page?: string
    size?: string
    sort?: string
    search?: string
    cursor?: string
    before?: string
    include?: string
  }
  /** `?include=a,b` by default; `false` sends nothing. */
  includeParams?: false | ((include: readonly string[]) => Record<string, string>)
  filterParams?: (filter: F) => Record<string, unknown>
  sortStyle?: (field: string, direction: SortDirection) => string
  /**
   * The list's query grammar (`defineQueryCodec`): each filter's name and value, the search, the sort syntax and
   * aliases (a field and direction in two params with `SortSyntax.pair`), and the page's params and first number, or
   * `offset` and `limit` with `PageStyle.offset`. It replaces `pageBase`, `sortStyle` and the page, size, sort and
   * search names in `params`; `filterParams` runs before it.
   */
  query?: QueryCodec<F>
  /**
   * The answer as a page, for one of another shape. Without it: an array, or the rows in `items`, `data` or `content`
   * and how many there are in `total`, `totalElements` or `meta.total`.
   */
  read?: (raw: unknown, response: Response) => Page<T>
  /** Default `PATCH`. */
  updateMethod?: typeof HttpMethod.patch | typeof HttpMethod.put
  /**
   * `BodyEncoding.json` by default, which refuses a body holding a file with a validation error on its field rather
   * than send it as `{}`. `BodyEncoding.multipart` sends creates and updates as `multipart/form-data`.
   */
  body?: BodyEncoding
  /** The JSON part's name with `BodyEncoding.multipart`: `data` by default. */
  dataPart?: string
  /**
   * Sent back on updates and deletes as `If-Match`, or as `field` in the body (`ifMatchVersion`, `bodyVersion`). A
   * version a resource's `concurrency` passes goes as `If-Match` without it. A 412, or a 409 carrying the record, to
   * a write that sent one is an `ErrorReason.editConflict`. The version is the row's own `field`, or the `ETag` of the
   * response it came in; a copy of that row (the cache makes them) has the last `ETag` read for its `id`.
   */
  version?: VersionTransport
  /** How the backend writes errors: `ErrorFormat.auto` by default, a preset, or your own parser. */
  errorFormat?: ErrorFormat | ErrorParser
  /** Each operation's path when it isn't the base. */
  paths?: OperationPaths<Id, F, Create>
  total?: TotalKind
  maxPageSize?: number
  /** `DELETE /x?…` with the filter instead of one call per id. */
  bulkByQuery?: boolean
  /** `GET /x?ids=1&ids=2`; `size` is the most ids per request. */
  batch?: boolean | { param?: string; size?: number }
  /** The server has `POST /x/restore` with `{ ids }`. */
  restore?: boolean
  /**
   * The server computes metrics: `GET /x?aggregate={"fn":"sum","field":"total"}` with the filter's parameters answers
   * `{ value, count, groups?, series? }`, as the OpenAPI contract says. Without it `defineMetric` reads the rows.
   */
  aggregate?: boolean
  mapError?: (error: ServiceError) => ServiceError
  /**
   * The app's `defineTenant(…)`: every request carries the session's tenant as its `send` says (the `X-Tenant-Id`
   * header by default, a `{tenant}` placeholder in the base and paths, or a query parameter), and a request without
   * an active tenant fails as forbidden before it leaves.
   */
  tenant?: Pick<AnyTenant, "send"> | undefined
}

function appendValue(params: URLSearchParams, name: string, value: unknown) {
  if (value === undefined || value === null || value === "") return
  if (Array.isArray(value)) {
    for (const entry of value) appendValue(params, name, entry)
    return
  }
  params.append(name, isRecord(value) ? JSON.stringify(value) : String(value))
}

function without(value: unknown, used: ReadonlySet<string>) {
  return used.size === 0 || !isRecord(value)
    ? value
    : Object.fromEntries(Object.entries(value).filter(([key]) => !used.has(key)))
}

/**
 * `GET /x?page=&size=&sort=`, `GET /x/:id`, `POST /x`, `PATCH /x/:id` and `DELETE /x/:id`. RFC 9457 problem details,
 * Spring validation and JSON:API errors become `ServiceError`s with their fields. `Create` and `Update` are the
 * bodies `POST` and `PATCH`/`PUT` send, partial rows by default.
 */
export function restService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>>(
  base: string,
  options: RestServiceOptions<T, F, Id, Create> = {},
): WritableService<T, Id, F, Create, Update> {
  const tenant = tenantRoute(options.tenant, base, options.paths ?? {})
  const home = tenant.base
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const names = {
    page: "page",
    size: "size",
    sort: "sort",
    search: "q",
    cursor: "cursor",
    before: "before",
    include: "include",
    ...options.params,
  }
  const pageBase = options.pageBase ?? 1
  const etags = new WeakMap<object, string>()
  const lastEtags = new Map<string, string>()
  let idOf = (row: T): unknown => valueAt(row, "id")
  const parseError = errorParserOf(options.errorFormat)
  const paths = tenant.paths
  const url = (path = "", params?: URLSearchParams, root = home) => {
    const query = params?.toString() ?? ""
    const filled = hasPlaceholders(root) ? fillPath(root, {}).path : root
    return `${filled.replace(/\/$/u, "")}${path}${query === "" ? "" : `?${query}`}`
  }
  const itemPath = (id: Id) => `/${pathSegment(id)}`
  const itemUrl = (id: Id, path: string | ((id: Id) => string) | undefined) => {
    if (isFunction(path)) return path(id)
    const root = path ?? home
    if (root.includes("{id}")) return fillPath(root, { id }).path
    return url(itemPath(id), undefined, fillPath(root, {}).path)
  }
  const fromValues = <Value>(
    path: string | ((value: Value) => string) | undefined,
    value: Value,
    values: unknown,
  ): FilledPath => {
    if (isFunction(path)) return { path: path(value), used: new Set() }
    const template = path ?? home
    return hasPlaceholders(template)
      ? fillPath(template, isRecord(values) ? values : {})
      : { path: template, used: new Set() }
  }
  const versionField = options.version?.field ?? "version"
  const sendsField = options.version?.send === VersionSend.field
  const versioned = (headers: Record<string, string>, body: unknown) =>
    headers["if-match"] !== undefined || (sendsField && isRecord(body) && body[versionField] !== undefined)
  const fail = (error: ServiceError) => new ServiceFailure(options.mapError ? options.mapError(error) : error)

  function encode(body: unknown, record: boolean): string | FormData {
    if (record && options.body === BodyEncoding.multipart) {
      const form = multipartOf(body, options.dataPart ?? "data")
      if (form instanceof FormData) return form
      throw fail(fileRefusal(form))
    }
    const files = filePaths(body, "")
    if (files.length > 0) throw fail(fileRefusal(files))
    return JSON.stringify(body)
  }

  async function call(
    method: HttpMethod,
    path: string,
    context: CallContext,
    body?: unknown,
    extra: Record<string, string> = {},
    record = false,
  ) {
    const payload = body === undefined ? undefined : encode(body, record)
    // Spec: header names are case-insensitive, so the app's `Content-Type` replaces the built-in one.
    const headers = new Headers({ accept: "application/json" })
    for (const [name, value] of Object.entries({ ...(await options.headers?.(context)), ...extra }))
      headers.set(name, value)
    // Security: the token has one place, so a service's own `Authorization` never goes, with a token or without one.
    if (headers.has("authorization")) warnDroppedAuthorization(`restService("${base}")`)
    headers.delete("authorization")
    const token = await context.session?.token?.()
    if (token !== undefined) headers.set("authorization", `Bearer ${token}`)
    // Spec: fetch writes a form's own `Content-Type`, with its boundary.
    if (payload instanceof FormData) headers.delete("content-type")
    else if (payload !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json")
    if (context.idempotencyKey !== undefined && method !== HttpMethod.get)
      headers.set("idempotency-key", context.idempotencyKey)
    const target = tenant.send(path, headers, context)
    let response: Response
    try {
      response = await send(target, {
        method,
        headers,
        signal: context.signal,
        ...(payload === undefined ? {} : { body: payload }),
      })
    } catch (error) {
      throw fail(toServiceError(error))
    }
    if (!response.ok) {
      const failure = await readHttpFailure(response)
      const error = parseError(failure)
      const stale = versioned(extra, body) ? staleWrite(error, failure.body, options.version) : undefined
      throw fail(stale ?? error)
    }
    await throwIfAwaiting(response)
    return response
  }

  function withVersion(body: unknown, version: Version | undefined) {
    const headers: Record<string, string> = {}
    if (version === undefined) return { body, headers }
    if (sendsField) return { body: { ...(isRecord(body) ? body : {}), [versionField]: version }, headers }
    headers["if-match"] = ifMatchValue(version, options.version)
    return { body, headers }
  }

  async function readRow(response: Response): Promise<T> {
    // Workaround: the server answers with the row as JSON; nothing here can check it against `T`.
    const row = assumeType<T>(await json(response))
    const etag = response.headers.get("etag")
    if (etag !== null && isRecord(row)) {
      etags.set(row, etag)
      const key = etagKey(idOf(row))
      if (key !== undefined) lastEtags.set(key, etag)
    }
    return row
  }

  const codec = options.query

  function filterParams(params: URLSearchParams, value: F, used: ReadonlySet<string> = new Set()) {
    const filter = options.filterParams ? options.filterParams(value) : isRecord(value) ? value : {}
    for (const [name, entry] of Object.entries(filter)) {
      if (used.has(name)) continue
      if (!codec) appendValue(params, name, entry)
      else if (entry !== undefined && entry !== null && entry !== "")
        for (const text of codec.encodeValue(name, entry)) params.append(codec.paramName(name), text)
    }
  }

  function sortParams(params: URLSearchParams, sort: Query<F>["sort"]) {
    if (codec) {
      for (const [name, value] of codec.encodeSortParams(sort)) params.append(name, value)
      return
    }
    for (const spec of sort)
      params.append(
        names.sort,
        options.sortStyle ? options.sortStyle(spec.field, spec.direction) : `${spec.field},${spec.direction}`,
      )
  }

  const searchName = codec?.names.search ?? names.search

  function listParams(query: Query<F>, used: ReadonlySet<string>) {
    const params = new URLSearchParams()
    filterParams(params, query.filter, used)
    if (query.search !== undefined && query.search !== "") params.set(searchName, query.search)
    sortParams(params, query.sort)
    if (query.include && query.include.length > 0 && options.includeParams !== false) {
      const written = options.includeParams
        ? options.includeParams(query.include)
        : { [names.include]: query.include.join(",") }
      for (const [name, value] of Object.entries(written)) params.set(name, value)
    }
    params.set(codec?.names.size ?? names.size, String(query.size))
    if (isPagePosition(query.position))
      params.set(
        codec?.names.page ?? names.page,
        codec ? codec.encodePage(query.position.page, query.size) : String(query.position.page - 1 + pageBase),
      )
    else if (query.position.cursor !== null)
      params.set(
        query.position.direction === CursorDirection.backward ? names.before : names.cursor,
        query.position.cursor,
      )
    return params
  }

  function targetParams(target: Target<Id, F>, used?: ReadonlySet<string>) {
    if (target.kind === TargetKind.ids) return undefined
    const params = new URLSearchParams()
    filterParams(params, target.filter, used)
    if (target.search !== undefined) params.set(searchName, target.search)
    for (const id of target.except) params.append("except", String(id))
    return params
  }

  const versionOf = (row: T): Version | undefined => {
    if (!options.version) return undefined
    if (options.version.read === VersionRead.etag) {
      if (!isRecord(row)) return undefined
      const key = etagKey(idOf(row))
      return etags.get(row) ?? (key === undefined ? undefined : lastEtags.get(key))
    }
    const value = valueAt(row, options.version.field ?? "version")
    return isString(value) || isNumber(value) ? value : undefined
  }

  const service: WritableService<T, Id, F, Create, Update> = {
    serves(record) {
      idOf = record.idOf
    },
    capabilities: {
      position: options.position ?? PagePositionKind.page,
      total: options.total ?? TotalKind.exact,
      ...(options.maxPageSize === undefined ? {} : { maxPageSize: options.maxPageSize }),
      ...(options.version ? { versioned: true } : {}),
      ...(options.updateMethod === HttpMethod.put ? { replaces: true } : {}),
      ...(options.bulkByQuery === true ? { bulkByQuery: true } : {}),
      ...(options.restore === true ? { restore: true } : {}),
      ...(options.tenant ? { tenant: options.tenant.send.transport } : {}),
      ...(isRecord(options.batch) && options.batch.size !== undefined ? { batchSize: options.batch.size } : {}),
    },
    async list(query, context) {
      const root = fromValues(paths.list, query.filter, query.filter)
      const response = await call(HttpMethod.get, url("", listParams(query, root.used), root.path), context)
      const raw = await json(response)
      return options.read ? options.read(raw, response) : defaultRead<T>(raw)
    },
    async get(id, context) {
      return readRow(await call(HttpMethod.get, itemUrl(id, paths.get), context))
    },
    ...(options.batch === undefined || options.batch === false
      ? {}
      : {
          async getMany(ids: readonly Id[], context: CallContext) {
            const params = new URLSearchParams()
            const name = isRecord(options.batch) ? (options.batch.param ?? "ids") : "ids"
            for (const id of ids) params.append(name, String(id))
            const raw = await json(await call(HttpMethod.get, url("", params, paths.getMany), context))
            const page = options.read ? undefined : defaultRead<T>(raw)
            return page ? page.items : promisedRows<T>(Array.isArray(raw) ? raw : [])
          },
        }),
    async create(input, context) {
      const root = fromValues(paths.create, input, input)
      return readRow(
        await call(HttpMethod.post, url("", undefined, root.path), context, without(input, root.used), {}, true),
      )
    },
    async update(id, patch, context) {
      const { body, headers } = withVersion(patch, context.version)
      return readRow(
        await call(options.updateMethod ?? HttpMethod.patch, itemUrl(id, paths.update), context, body, headers, true),
      )
    },
    async request({ method, path, values, body: given, record }, context) {
      const { body, headers } = withVersion(given, context.version)
      const filled = fillPath(requestTemplate(home, tenant.path(path)), values)
      const holdsFile = filePaths(body).length > 0
      const response = await call(method, filled.path, context, body, headers, holdsFile)
      return record ? readRow(response) : json(response)
    },
    async remove(target, context) {
      if (target.kind === TargetKind.ids) {
        const version = target.ids.length === 1 ? context.version : undefined
        const headers: Record<string, string> =
          version === undefined ? {} : { "if-match": ifMatchValue(version, options.version) }
        await Promise.all(
          target.ids.map((id) => call(HttpMethod.delete, itemUrl(id, paths.remove), context, undefined, headers)),
        )
        return
      }
      if (options.bulkByQuery !== true)
        throw new ServiceFailure(serviceError(ServiceErrorKind.validation, "This service removes by id only."))
      const root = fromValues(isString(paths.remove) ? paths.remove : home, target.filter, target.filter)
      await call(HttpMethod.delete, url("", targetParams(target, root.used), root.path), context)
    },
    async restore(target, context) {
      const suffix = paths.restore === undefined ? "/restore" : ""
      if (target.kind === TargetKind.ids)
        await call(HttpMethod.post, url(suffix, undefined, paths.restore), context, { ids: target.ids })
      else {
        const root = fromValues(paths.restore, target.filter, target.filter)
        await call(HttpMethod.post, url(suffix, targetParams(target, root.used), root.path), context)
      }
    },
    ...(paths.count === undefined
      ? {}
      : {
          async count(filter: F, context: CountContext) {
            const params = new URLSearchParams()
            const root = fromValues(paths.count, filter, filter)
            filterParams(params, filter, root.used)
            if (context.search !== undefined && context.search !== "") params.set(searchName, context.search)
            return countOf(await json(await call(HttpMethod.get, url("", params, root.path), context)))
          },
        }),
    async export(query, format, context) {
      const root = fromValues(paths.list, query.filter, query.filter)
      const params = new URLSearchParams()
      filterParams(params, query.filter, root.used)
      if (query.search !== undefined && query.search !== "") params.set(searchName, query.search)
      sortParams(params, query.sort)
      // Perf: only an export reads files, so its code loads with the first one.
      const { restExport } = await import("./rest-export.ts")
      return restExport({ params, format, columns: context.columns }, (accept) =>
        call(HttpMethod.get, url("", params, root.path), context, undefined, { accept }),
      )
    },
    ...(options.aggregate === true
      ? {
          async aggregate(query: AggregateQuery<F>, context: CallContext) {
            const root = fromValues(paths.list, query.filter, query.filter)
            const params = new URLSearchParams()
            filterParams(params, query.filter, root.used)
            if (query.search !== undefined && query.search !== "") params.set(searchName, query.search)
            params.set("aggregate", aggregateParam(query))
            return readAggregateResult(await json(await call(HttpMethod.get, url("", params, root.path), context)))
          },
        }
      : {}),
    versionOf,
  }
  return { ...service, wire: { base, options, own: service } }
}
