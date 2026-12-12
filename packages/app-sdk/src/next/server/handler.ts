import {
  ErrorReason,
  FilterKind,
  ResourceAction,
  ServiceErrorKind,
  SortDirection,
  TargetKind,
} from "../../core/constants.ts"
import { PageStyle, type QueryCodec } from "../../codec/query-codec.ts"
import { isPagePosition, type CallContext, type Page, type Query, type SortSpec } from "../../core/contracts.ts"
import { ServiceFailure, isServiceError, serviceError, toServiceError, type ServiceError } from "../../core/errors.ts"
import { isOneOf, isRecord, valuesOf } from "../../core/guards.ts"
import { ErrorFormat } from "../../errors/formats.ts"
import { definedLocales, localeOfCode, packageText } from "../../i18n/app-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { MessageValues } from "../../i18n/format.ts"
import type { Locale } from "../../i18n/locale.ts"
import { searchKey, type AnyResource } from "../../resource/resource.ts"
import { valueAt } from "../../services/memory-query.ts"
import type { Session } from "../../session/session.ts"
import type { RouteParams } from "../screen.ts"
import { restErrorResponse, springErrorResponse } from "./error-responses.ts"
import { etagOf, filterableKeys, inRoute, matchesVersion, routeOf } from "./handler-route.ts"
import { withLocale } from "./locale-scope.ts"
import type { AnyService } from "./prefetch.ts"
import { isSignedIn } from "./session-guard.ts"
import { requestTenant, tenantSession } from "./tenant.ts"
import { tenantOf } from "../../session/scope.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"
import { parseAggregateSpec, type AggregateResult } from "../../metric/aggregate.ts"
import { aggregateByReading } from "./aggregate.ts"

export type NextRouteContext = { params: Promise<RouteParams> }

export type RouteHandler = (request: Request, context: NextRouteContext) => Promise<Response>

export type ResourceHandler = {
  GET: RouteHandler
  POST: RouteHandler
  PATCH: RouteHandler
  PUT: RouteHandler
  DELETE: RouteHandler
}

export type ResourceHandlerOptions = {
  /** The resource's own by default. */
  service?: AnyService
  /** With `tenant`, it gets the tenant the request names, for a session whose roles follow it. */
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /**
   * The app's `defineTenant(…)`: the request's tenant (its `[tenant]` param or URL segment, its subdomain, or the
   * session's) must be one the session belongs to, else it answers 404; the services get the session in that tenant,
   * and with the tenant's `field` every read is filtered by it, every create carries it and no update moves it.
   */
  tenant?: AnyTenant
  /** The route param that holds the tenant with a path location: `tenant` by default. */
  tenantParam?: string
  /** A request without a signed-in `session` answers 401 `unauthorized`, which signs the browser out. */
  requireSignIn?: boolean
  /**
   * Default: the service's `maxPageSize`, or 100. A larger size is served at this one from the same row: with
   * `PageStyle.offset`, `offset=500&limit=500` lists rows 500 to 599 under a cap of 100.
   */
  maxPageSize?: number
  /** How errors go back: RFC 9457 problems by default (`ErrorFormat.auto`), or the `rest` or `spring` preset. */
  errorFormat?: ErrorFormat
  /** The grammar the browser's service writes its list query in (`restService`'s `query`). */
  query?: QueryCodec<unknown>
  /**
   * The route param that holds the id: `id` for `[[...id]]`, the default, which also takes a catch-all of another
   * name. The other params are the scope: `[projectId]` filters every read and is written into every create.
   */
  idParam?: string
  /** Keys a list may filter on besides the resource's filters, columns, fields, relation keys and scope. */
  filterable?: readonly string[]
  /**
   * The app's `defineLocales(…)`: the handler answers in the request's language (its cookie, then `Accept-Language`),
   * refusals and errors included. Default: the app's, once it defined one.
   */
  locales?: AppLocales
  /** The request's language code when the profile decides it too: the app's `nextLocale(…)`. */
  locale?: () => string | Promise<string>
}

const statusOf = {
  [ServiceErrorKind.validation]: 422,
  [ServiceErrorKind.conflict]: 409,
  [ServiceErrorKind.forbidden]: 403,
  [ServiceErrorKind.notFound]: 404,
  [ServiceErrorKind.network]: 502,
  [ServiceErrorKind.server]: 500,
  [ServiceErrorKind.aborted]: 499,
} as const satisfies Record<ServiceErrorKind, number>

const reserved = new Set(["page", "size", "sort", searchKey, "except", "ids", "include"])
const sortDirections = valuesOf(SortDirection)

const said = (key: string, values?: MessageValues) => packageText(`handler.${key}`, values)

function fail(kind: ServiceErrorKind, message: string): never {
  throw new ServiceFailure(serviceError(kind, message))
}

/**
 * An RFC 9457 problem: field errors as `errors[{ field, message, code }]`, a conflict's `current` row. `restService`
 * reads it back into the same error.
 */
export function problemResponse(error: ServiceError): Response {
  const status = error.status ?? statusOf[error.kind]
  const body = {
    type: "about:blank",
    title: error.kind,
    status,
    detail: error.message,
    ...(error.reason === undefined ? {} : { reason: error.reason }),
    ...(error.fields
      ? { errors: error.fields.map((field) => ({ field: field.path, message: field.message, code: field.code })) }
      : {}),
    ...(error.kind === ServiceErrorKind.conflict && error.current !== undefined ? { current: error.current } : {}),
  }
  return Response.json(body, { status, headers: { "content-type": "application/problem+json" } })
}

export function safeError(error: unknown): ServiceError {
  if (error instanceof ServiceFailure || isServiceError(error)) return toServiceError(error)
  const normalized = toServiceError(error)
  if (normalized.kind === ServiceErrorKind.aborted) return normalized
  // Security: an unexpected exception's message can name tables, paths or queries; the client gets a generic one.
  return serviceError(ServiceErrorKind.server, said("failed"))
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

function sortOf(values: readonly string[]): SortSpec[] {
  return values.flatMap((value) => {
    const at = value.lastIndexOf(",")
    const direction = value.slice(at + 1)
    return at > 0 && isOneOf(sortDirections, direction) ? [{ field: value.slice(0, at), direction }] : []
  })
}

function wholeNumber(raw: string | null, fallback: number) {
  const value = Number(raw ?? "")
  return Number.isInteger(value) && value > 0 ? value : fallback
}

function byKind(kind: FilterKind | undefined, values: readonly string[]): unknown {
  const first = values[0] ?? ""
  if (kind === FilterKind.multiSelect) return values
  if (kind === FilterKind.boolean || kind === FilterKind.checkbox) return first === "true"
  if (kind === FilterKind.dateRange || kind === FilterKind.numberRange) return parseJson(first)
  return values.length > 1 ? values : first
}

const listReserved = new Set(["except", "ids", "include"])

function queryOfCodec(
  resource: AnyResource,
  params: URLSearchParams,
  maxPageSize: number,
  codec: QueryCodec<unknown>,
): Query<unknown> {
  const kinds = new Map(resource.filters().map((filter) => [filter.key, filter.kind]))
  const keys = [
    ...new Set(
      [...params.keys()].flatMap((name) => {
        const key = listReserved.has(name) ? undefined : codec.keyOf(name)
        return key === undefined ? [] : [key]
      }),
    ),
  ]
  const read = codec.decode(params, { keys, decode: (key, values) => byKind(kinds.get(key), values) })
  const include = (params.get("include") ?? "").split(",").filter((name) => name !== "")
  const size = Math.min(read.size, maxPageSize)
  const offset = offsetOf(params, codec)
  return {
    ...(include.length > 0 ? { include } : {}),
    filter: resource.filterOf(read.filter),
    search: read.search === "" ? undefined : read.search,
    sort: read.sort,
    size,
    position: { page: offset === undefined ? read.page : Math.floor(offset / size) + 1 },
  }
}

function offsetOf(params: URLSearchParams, codec: QueryCodec<unknown> | undefined) {
  if (codec?.grammar.page?.style !== PageStyle.offset) return undefined
  const value = Number(params.get(codec.names.page) ?? "")
  return Number.isInteger(value) && value > 0 ? value : 0
}

async function listFromOffset(service: AnyService, query: Query<unknown>, skip: number, context: CallContext) {
  const first: Page<unknown> = await service.list(query, context)
  if (skip === 0 || !isPagePosition(query.position)) return first
  const more = first.items.length === query.size && first.hasMore !== false
  const next: Page<unknown> | undefined = more
    ? await service.list({ ...query, position: { page: query.position.page + 1 } }, context)
    : undefined
  const items = [...first.items, ...(next?.items ?? [])].slice(skip, skip + query.size)
  const hasMore = next?.hasMore ?? (first.hasMore === undefined ? undefined : false)
  return { ...first, items, ...(hasMore === undefined ? {} : { hasMore }) }
}

/**
 * Reads params as `restService` writes them: filters by their declared kind, `q`, `sort`, `size`, `page`. With a
 * `codec`, as that grammar writes them. The size is capped at `maxPageSize` first; with `PageStyle.offset`, the page is
 * the one of that size that holds the offset.
 */
export function queryOfSearch(
  resource: AnyResource,
  params: URLSearchParams,
  maxPageSize = 100,
  codec?: QueryCodec<unknown>,
): Query<unknown> {
  if (codec) return queryOfCodec(resource, params, maxPageSize, codec)
  const kinds = new Map(resource.filters().map((filter) => [filter.key, filter.kind]))
  const filter: Record<string, unknown> = {}
  for (const name of new Set(params.keys())) {
    if (reserved.has(name)) continue
    filter[name] = byKind(kinds.get(name), params.getAll(name))
  }
  const search = params.get(searchKey)
  const include = (params.get("include") ?? "").split(",").filter((name) => name !== "")
  return {
    ...(include.length > 0 ? { include } : {}),
    filter: resource.filterOf(filter),
    search: search === null || search === "" ? undefined : search,
    sort: sortOf(params.getAll("sort")),
    size: Math.min(wholeNumber(params.get("size"), 25), maxPageSize),
    position: { page: wholeNumber(params.get("page"), 1) },
  }
}

async function bodyOf(request: Request): Promise<unknown> {
  const raw = await request.text()
  const body = raw === "" ? undefined : parseJson(raw)
  if (body === undefined) fail(ServiceErrorKind.validation, said("notJson"))
  return body
}

const ctx = (request: Request, session: Session | undefined) => ({ signal: request.signal, session })

async function inTenant(tenant: AnyTenant, session: Session | undefined, id: string | undefined, request: Request) {
  if (id === undefined) fail(ServiceErrorKind.forbidden, packageText("tenant.none"))
  const member = await tenantSession(tenant, session, id, request.signal)
  // Security: a tenant the session doesn't belong to answers as missing, so its existence stays unknown.
  if (member === null) fail(ServiceErrorKind.notFound, said("noRecord"))
  return member ?? session
}

/**
 * Serves a service the way `restService` calls it (`If-Match` and `ETag` carry the version). `can` is asked with the
 * session, then with each row: a list drops refused rows (its total still counts them), a create checks the new row,
 * an update the record before and after a body that can't move its id or scope. Lists filter only on the keys the
 * resource shows or declares. With `concurrency`, a stale `If-Match` fails with a 412 that carries the record.
 */
export function resourceHandler(resource: AnyResource, options: ResourceHandlerOptions = {}): ResourceHandler {
  const service: AnyService = options.service ?? resource.service
  const maxPageSize = options.maxPageSize ?? service.capabilities.maxPageSize ?? 100
  const errorResponse = (error: ServiceError, request: Request) =>
    options.errorFormat === ErrorFormat.rest
      ? restErrorResponse(error)
      : options.errorFormat === ErrorFormat.spring
        ? springErrorResponse(error, request, resource.key)
        : problemResponse(error)

  async function localeOf(request: Request): Promise<Locale | undefined> {
    const locales = options.locales ?? definedLocales()
    if (options.locale) {
      const code = await options.locale()
      return locales?.get(code) ?? localeOfCode(code)
    }
    return locales?.fromRequest({ headers: request.headers })
  }

  function demand(action: ResourceAction, row: unknown, session: Session | undefined) {
    const notAllowed = said("notAllowed")
    const allowed = resource.check(action, row, { session, notAllowed })
    if (allowed !== true) fail(ServiceErrorKind.forbidden, allowed.reason === "" ? notAllowed : allowed.reason)
  }

  const readable = (row: unknown, session: Session | undefined) =>
    resource.check(ResourceAction.get, row, { session }) === true

  function handle(
    run: (
      request: Request,
      id: string | undefined,
      session: Session | undefined,
      fixed: Readonly<Record<string, unknown>>,
    ) => Promise<Response>,
  ) {
    const answer = async (request: Request, context: NextRouteContext) => {
      try {
        const tenant = options.tenant
        const param = options.tenantParam ?? "tenant"
        const params = await context.params
        const route = tenant ? Object.fromEntries(Object.entries(params).filter(([key]) => key !== param)) : params
        const { id, fixed } = routeOf(resource, route, options.idParam)
        if (id === null) fail(ServiceErrorKind.notFound, said("noPath"))
        const named = tenant ? await requestTenant(tenant, { params, param, request }) : undefined
        const given = await options.session?.({ tenant: named })
        const session = tenant ? await inTenant(tenant, given, named ?? tenantOf(given), request) : given
        if (options.requireSignIn === true && !isSignedIn(session))
          throw new ServiceFailure(
            serviceError(ServiceErrorKind.forbidden, said("signedOut"), {
              status: 401,
              reason: ErrorReason.unauthorized,
            }),
          )
        const field = tenant?.options.field
        const scoped = field === undefined ? fixed : { ...fixed, [field]: tenantOf(session) }
        return await run(request, id, session, scoped)
      } catch (error) {
        return errorResponse(safeError(error), request)
      }
    }
    return async (request: Request, context: NextRouteContext) => {
      const locale = await localeOf(request).catch(() => undefined)
      return locale ? withLocale(locale, () => answer(request, context)) : answer(request, context)
    }
  }

  async function existing(
    id: string,
    request: Request,
    session: Session | undefined,
    fixed: Readonly<Record<string, unknown>>,
  ): Promise<unknown> {
    const row: unknown = await service.get(resource.parseId(id), ctx(request, session))
    if (!inRoute(row, fixed)) fail(ServiceErrorKind.notFound, said("noRecord"))
    return row
  }

  const checksVersion = resource.options.concurrency !== undefined
  const versionOf = (row: unknown) => (checksVersion ? resource.versionOf(row) : service.versionOf?.(row))

  function withVersion(row: unknown, init: ResponseInit = {}) {
    const version = isRecord(row) ? versionOf(row) : undefined
    return Response.json(row, version === undefined ? init : { ...init, headers: { etag: etagOf(version) } })
  }

  function demandVersion(current: unknown, version: string | null) {
    if (!checksVersion || version === null) return
    const now = resource.versionOf(current)
    if (now === undefined || matchesVersion(version, now)) return
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.conflict, said("changed"), {
        status: 412,
        reason: ErrorReason.editConflict,
        current,
      }),
    )
  }

  function sentVersion(current: unknown, sent: string | null) {
    const stored = service.versionOf?.(current)
    if (checksVersion) return service.capabilities.versioned === true && stored !== undefined ? { version: stored } : {}
    if (sent === null) return {}
    return { version: stored !== undefined && matchesVersion(sent, stored) ? stored : sent }
  }

  function demandSameKeys(current: unknown, patch: unknown, fixed: Readonly<Record<string, unknown>>) {
    const merged = { ...(isRecord(current) ? current : {}), ...(isRecord(patch) ? patch : {}) }
    if (resource.idKey(resource.idOf(merged)) !== resource.idKey(resource.idOf(current)))
      fail(ServiceErrorKind.validation, said("idChanged"))
    const keys = [...Object.keys(fixed), ...(resource.scope ? [resource.scope.key] : [])]
    const moved = keys.find((key) => String(valueAt(merged, key)) !== String(valueAt(current, key)))
    if (moved !== undefined) fail(ServiceErrorKind.validation, said("keyChanged", { key: moved }))
    return merged
  }

  const update = handle(async (request, id, session, fixed) => {
    if (id === undefined) fail(ServiceErrorKind.notFound, said("updateNeedsId"))
    const current = await existing(id, request, session, fixed)
    demand(ResourceAction.update, current, session)
    const version = request.headers.get("if-match")
    demandVersion(current, version)
    const patch = await bodyOf(request)
    demand(ResourceAction.update, demandSameKeys(current, patch, fixed), session)
    const row: unknown = await service.update(resource.parseId(id), patch, {
      ...ctx(request, session),
      ...sentVersion(current, version),
    })
    return withVersion(row)
  })

  const filterable = (fixed: Readonly<Record<string, unknown>>) => filterableKeys(resource, fixed, options.filterable)

  function listQuery(params: URLSearchParams, fixed: Readonly<Record<string, unknown>>) {
    const query = queryOfSearch(resource, params, maxPageSize, options.query)
    const filter = isRecord(query.filter) ? query.filter : {}
    const allowed = filterable(fixed)
    const refused = Object.keys(filter).find((key) => !allowed.has(key))
    if (refused !== undefined) fail(ServiceErrorKind.validation, said("notAFilter", { key: refused }))
    return { query, filter, allowed }
  }

  async function aggregateOf(
    request: Request,
    raw: string,
    params: URLSearchParams,
    session: Session | undefined,
    fixed: Readonly<Record<string, unknown>>,
  ): Promise<AggregateResult> {
    const spec = parseAggregateSpec(raw)
    if (!spec) fail(ServiceErrorKind.validation, said("notAnAggregate"))
    const rest = new URLSearchParams(params)
    rest.delete("aggregate")
    const { query, filter, allowed } = listQuery(rest, fixed)
    // Security: a metric reads only what the resource shows or declares, never a field it keeps hidden.
    const keys = [spec.field, spec.groupBy, spec.bucket?.field, spec.range?.field]
    const hidden = keys.find((key) => key !== undefined && !allowed.has(key))
    if (hidden !== undefined) fail(ServiceErrorKind.validation, said("notAggregable", { key: hidden }))
    const scoped = { filter: { ...filter, ...fixed }, search: query.search }
    if (service.aggregate) return service.aggregate({ ...spec, ...scoped }, ctx(request, session))
    // Security: without the service's own aggregate, rows a row rule in `can` hides don't count.
    return aggregateByReading(service, scoped, spec, ctx(request, session), (row) => readable(row, session))
  }

  return {
    GET: handle(async (request, id, session, fixed) => {
      if (id === undefined) {
        demand(ResourceAction.list, undefined, session)
        const params = new URL(request.url).searchParams
        const aggregate = params.get("aggregate")
        if (aggregate !== null) return Response.json(await aggregateOf(request, aggregate, params, session, fixed))
        const ids = params.getAll("ids")
        if (ids.length > 0) {
          const parsed: unknown[] = ids.slice(0, maxPageSize).map((raw): unknown => resource.parseId(raw))
          const getMany = service.getMany
          const found: unknown[] = getMany
            ? await getMany.call(service, parsed, ctx(request, session))
            : await Promise.all(parsed.map((one): Promise<unknown> => service.get(one, ctx(request, session))))
          const rows = found.filter((row) => inRoute(row, fixed))
          for (const row of rows) demand(ResourceAction.get, row, session)
          return Response.json(rows)
        }
        const { query, filter } = listQuery(params, fixed)
        const skip = (offsetOf(params, options.query) ?? 0) % query.size
        const page: Page<unknown> = await listFromOffset(
          service,
          { ...query, filter: { ...filter, ...fixed } },
          skip,
          ctx(request, session),
        )
        // Security: a row rule in `can` hides rows the list query returned; the service's total still counts them.
        return Response.json({ ...page, items: page.items.filter((row) => readable(row, session)) })
      }
      const row = await existing(id, request, session, fixed)
      demand(ResourceAction.get, row, session)
      return withVersion(row)
    }),
    POST: handle(async (request, id, session, fixed) => {
      if (id !== undefined) fail(ServiceErrorKind.notFound, said("createOnCollection"))
      const input = await bodyOf(request)
      const body = Object.keys(fixed).length === 0 ? input : { ...(isRecord(input) ? input : {}), ...fixed }
      demand(ResourceAction.create, body, session)
      const row: unknown = await service.create(body, ctx(request, session))
      return withVersion(row, { status: 201 })
    }),
    PATCH: update,
    PUT: update,
    DELETE: handle(async (request, id, session, fixed) => {
      if (id === undefined) fail(ServiceErrorKind.validation, said("removeById"))
      const current = await existing(id, request, session, fixed)
      demand(ResourceAction.remove, current, session)
      const version = request.headers.get("if-match")
      demandVersion(current, version)
      await service.remove(
        { kind: TargetKind.ids, ids: [resource.parseId(id)] },
        { ...ctx(request, session), ...sentVersion(current, version) },
      )
      return new Response(null, { status: 204 })
    }),
  }
}
