import { headers } from "next/headers"

import { createBackendClient, joinUrl, type Backend, type BackendClientOptions } from "../../backend/backend.ts"
import { HttpMethod } from "../../services/rest-service.ts"
import { UploadMethod } from "../../upload/request.ts"

export type NextBackendOptions = Omit<BackendClientOptions, "baseUrl" | "credentials"> & {
  /** The backend's origin, with any path prefix: `https://api.example.com`. */
  baseUrl: string
  /** The incoming request's headers sent along, by name: `cookie` and `accept-language` by default. */
  forwardHeaders?: readonly string[]
}

const defaultForwarded = ["cookie", "accept-language"] as const

async function forwardedHeaders(names: readonly string[]) {
  const incoming = await headers()
  const entries = names.flatMap((name) => {
    const value = incoming.get(name)
    return value === null ? [] : [[name.toLowerCase(), value] as const]
  })
  return Object.fromEntries(entries)
}

/**
 * The backend as the person calling: every call sends the request's cookie and `accept-language` (from
 * `next/headers`), so it works in server components, route handlers and server actions. Answers aren't cached.
 */
export function createBackend(options: NextBackendOptions): Backend {
  const names = options.forwardHeaders ?? defaultForwarded
  return createBackendClient({
    ...options,
    cache: options.cache ?? "no-store",
    headers: async () => ({ ...(await forwardedHeaders(names)), ...(await options.headers?.()) }),
  })
}

export type BackendProxyOptions = {
  baseUrl: string
  fetch?: typeof fetch
}

export type BackendProxy = Readonly<Record<HttpMethod, (request: Request) => Promise<Response>>>

// Spec: RFC 9110 §7.6.1 connection-specific fields don't cross a proxy, and `host` names this server. A request's
// body streams through as it came, so its length and encoding still hold (S3 needs the length of a streamed PUT);
// fetch already decoded a response's body, so those two no longer hold for it.
const notForwardedRequest = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "host",
])
const notForwardedResponse = new Set([...notForwardedRequest, "content-length", "content-encoding"])

function copyHeaders(from: Headers, dropped: ReadonlySet<string>) {
  const copy = new Headers()
  for (const [name, value] of from) if (!dropped.has(name) && name !== "set-cookie") copy.append(name, value)
  for (const cookie of from.getSetCookie()) copy.append("set-cookie", cookie)
  return copy
}

type StreamedRequestInit = RequestInit & {
  /** Spec: fetch needs `duplex: "half"` to send a `ReadableStream` body. */
  duplex?: "half"
}

/**
 * Route handlers for `app/api/[...path]/route.ts` that pass each request on to the same path on `baseUrl`, headers,
 * body and `Set-Cookie` included. For a backend whose address is known only at run time; `backendRewrites` in
 * `next.config` does the same without a handler.
 */
export function backendProxy(options: BackendProxyOptions): BackendProxy {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  async function pass(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const body = request.method !== HttpMethod.get && request.method !== UploadMethod.head ? request.body : null
    const init: StreamedRequestInit = {
      method: request.method,
      headers: copyHeaders(request.headers, notForwardedRequest),
      redirect: "manual",
      cache: "no-store",
      signal: request.signal,
      // Perf: the body streams to the backend as it arrives, never held whole in memory.
      ...(body === null ? {} : { body, duplex: "half" }),
    }
    const upstream = await send(joinUrl(options.baseUrl, `${url.pathname}${url.search}`), init)
    const passed = copyHeaders(upstream.headers, notForwardedResponse)
    if (passed.get("content-type")?.startsWith("text/event-stream") === true) {
      // Perf: compression and proxies (nginx) hold a stream's events back unless told not to transform or buffer it.
      passed.set("cache-control", "no-cache, no-transform")
      passed.set("x-accel-buffering", "no")
    }
    return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: passed })
  }
  return { GET: pass, POST: pass, PUT: pass, PATCH: pass, DELETE: pass }
}
