import { assumeType } from "../core/assume.ts"
import { ServiceFailure, toServiceError } from "../core/errors.ts"
import { isRecord, isString } from "../core/guards.ts"
import type { Errors } from "../errors/define-errors.ts"
import { errorParserOf, readHttpFailure, type ErrorFormat, type ErrorParser } from "../errors/formats.ts"
import { HttpMethod } from "../services/rest-service.ts"

export type BackendQuery = Readonly<Record<string, unknown>> | URLSearchParams

export type BackendRequest = {
  method?: HttpMethod
  /** Arrays repeat the parameter; `undefined`, `null` and `""` are left out. */
  query?: BackendQuery
  /** Sent as JSON, unless it's a string, `FormData`, `Blob`, `URLSearchParams` or `ArrayBuffer`. */
  body?: unknown
  headers?: Readonly<Record<string, string>>
  signal?: AbortSignal | undefined
}

type BodylessRequest = Omit<BackendRequest, "method" | "body">

export type Backend = {
  /** The parsed JSON body, `undefined` when it's empty. Rejects with a `ServiceFailure` for a failed status. */
  request<T = unknown>(path: string, request?: BackendRequest): Promise<T>
  get<T = unknown>(path: string, request?: BodylessRequest): Promise<T>
  post<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  put<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  patch<T = unknown>(path: string, body?: unknown, request?: BodylessRequest): Promise<T>
  delete<T = unknown>(path: string, request?: BodylessRequest): Promise<T>
  /** The response as it came, for a body that isn't JSON; a failed status still rejects. */
  response(path: string, request?: BackendRequest): Promise<Response>
  url(path: string, query?: BackendQuery): string
  /** `""` for the page's own origin. */
  readonly baseUrl?: string
  readonly credentials?: RequestCredentials
  /** The client's own headers (CSRF, tenant), read now; uploads send them to the backend. */
  headers?(): Promise<Readonly<Record<string, string>>>
}

export type BackendClientOptions = {
  /** `""` by default: the page's own origin, which proxies `/api/*` to the backend. */
  baseUrl?: string
  fetch?: typeof fetch
  /** Read on every call. */
  headers?: () => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `same-origin` by default, so the session cookie goes along. */
  credentials?: RequestCredentials
  cache?: RequestCache
  /** Classifies a failure, so its `codes` give the error its reason before it rejects. */
  errors?: Errors
  /** How the backend writes a failure: `auto` by default, a preset or the `ErrorParser` its services take. */
  errorFormat?: ErrorFormat | ErrorParser
}

function appendValue(params: URLSearchParams, name: string, value: unknown) {
  if (value === undefined || value === null || value === "") return
  if (Array.isArray(value)) {
    const values: readonly unknown[] = value
    for (const entry of values) appendValue(params, name, entry)
    return
  }
  params.append(name, isRecord(value) ? JSON.stringify(value) : String(value))
}

function searchOf(query: BackendQuery | undefined) {
  if (query === undefined) return ""
  const params = query instanceof URLSearchParams ? query : new URLSearchParams()
  if (!(query instanceof URLSearchParams))
    for (const [name, value] of Object.entries(query)) appendValue(params, name, value)
  const text = params.toString()
  return text === "" ? "" : `?${text}`
}

/** `baseUrl` and `path` joined by one slash. */
export function joinUrl(baseUrl: string, path: string, query?: BackendQuery): string {
  const base = baseUrl.replace(/\/+$/u, "")
  const tail = path === "" || path.startsWith("/") || path.startsWith("?") ? path : `/${path}`
  return `${base}${tail}${searchOf(query)}`
}

const isRawBody = (body: unknown): body is string | FormData | Blob | URLSearchParams | ArrayBuffer =>
  isString(body) ||
  body instanceof FormData ||
  body instanceof Blob ||
  body instanceof URLSearchParams ||
  body instanceof ArrayBuffer

async function jsonOf(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined
  const text = await response.text()
  return text === "" ? undefined : JSON.parse(text)
}

/**
 * A fetch for the app's backend: joins `baseUrl` and the path, sends JSON, reads JSON, and rejects a failed status
 * with a `ServiceFailure` read from its body by `errorFormat` (by default RFC 9457, `{ message, code, errors }`, the same
 * under `error`, Spring's `errors`).
 */
export function createBackendClient(options: BackendClientOptions = {}): Backend {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const baseUrl = options.baseUrl ?? ""
  const url = (path: string, query?: BackendQuery) => joinUrl(baseUrl, path, query)
  const credentials = options.credentials ?? "same-origin"
  const parse = errorParserOf(options.errorFormat)
  const fail = (error: ServiceFailure) => (options.errors ? new ServiceFailure(options.errors.classify(error)) : error)

  async function response(path: string, given: BackendRequest = {}): Promise<Response> {
    const { body } = given
    const headers: Record<string, string> = {
      accept: "application/json",
      ...(body === undefined || isRawBody(body) ? {} : { "content-type": "application/json" }),
      ...(await options.headers?.()),
      ...given.headers,
    }
    let answer: Response
    try {
      answer = await send(url(path, given.query), {
        method: given.method ?? (body === undefined ? HttpMethod.get : HttpMethod.post),
        headers,
        credentials,
        ...(options.cache === undefined ? {} : { cache: options.cache }),
        ...(given.signal === undefined ? {} : { signal: given.signal }),
        ...(body === undefined ? {} : { body: isRawBody(body) ? body : JSON.stringify(body) }),
      })
    } catch (error) {
      throw fail(new ServiceFailure(toServiceError(error)))
    }
    if (!answer.ok) throw fail(new ServiceFailure(parse(await readHttpFailure(answer))))
    return answer
  }

  async function request<T>(path: string, given: BackendRequest = {}): Promise<T> {
    // Workaround: the backend promises its JSON is a `T`; parse it with a schema where that matters.
    return assumeType<T>(await jsonOf(await response(path, given)))
  }

  const withBody =
    (method: HttpMethod) =>
    <T>(path: string, body?: unknown, given: BodylessRequest = {}) =>
      request<T>(path, { ...given, method, body })

  return {
    request,
    get: (path, given = {}) => request(path, { ...given, method: HttpMethod.get }),
    post: withBody(HttpMethod.post),
    put: withBody(HttpMethod.put),
    patch: withBody(HttpMethod.patch),
    delete: (path, given = {}) => request(path, { ...given, method: HttpMethod.delete }),
    response,
    url,
    baseUrl,
    credentials,
    headers: async () => ({ ...(await options.headers?.()) }),
  }
}
