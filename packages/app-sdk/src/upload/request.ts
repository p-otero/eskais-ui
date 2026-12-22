import { warnDroppedAuthorization } from "../core/development.ts"
import type { Backend } from "../backend/backend.ts"
import type { CallContext } from "../core/contracts.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { sendWithProgress, type XhrResponse } from "./xhr.ts"

/**
 * Who a request carries the session to: `session` sends the backend client's headers and credentials, the session's
 * bearer token and the idempotency key; `none` sends only the transport's own headers, for a third-party store.
 */
export const UploadAuth = { session: "with-session", none: "without-session" } as const
export type UploadAuth = (typeof UploadAuth)[keyof typeof UploadAuth]

/** `HttpMethod` and `HEAD`, which asks a tus server for an upload's offset. */
export const UploadMethod = { ...HttpMethod, head: "HEAD" } as const
export type UploadMethod = (typeof UploadMethod)[keyof typeof UploadMethod]

export type UploadRequest = {
  method: UploadMethod
  /** A relative URL is joined to the backend client's `baseUrl`. */
  url: string
  /** None for a `HEAD` or a status query; a string for an XML or JSON body (Azure's block list). */
  body?: Blob | FormData | string | undefined
  headers?: Readonly<Record<string, string>>
  /**
   * `UploadAuth.session` by default for a relative URL or one on the page's or the backend's origin, `none` for any
   * other: a third party never gets the session's token unless this says so.
   */
  auth?: UploadAuth
  /** Statuses outside 200–299 that resolve instead of rejecting, like GCS's `308 Resume Incomplete`. */
  accept?: readonly number[]
}

export type UploadResponse = XhrResponse

export type UploadRequestContext = CallContext & {
  /** The app's backend client: its `baseUrl`, headers (CSRF) and credentials. */
  backend?: Backend | undefined
  onProgress?: (loaded: number, total?: number) => void
}

const withoutAuthorization = (headers: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "authorization"))

// Security: the token has one place: a transport's own `Authorization` never goes, and the token's replaces the
// backend client's, as it does for every other call to the backend.
async function sessionHeaders(
  context: CallContext,
  backend: Readonly<Record<string, string>> | undefined,
  own: Readonly<Record<string, string>>,
) {
  const token = await context.session?.token?.()
  if (Object.keys(own).some((name) => name.toLowerCase() === "authorization")) warnDroppedAuthorization("An upload")
  const shared = token === undefined ? { ...backend } : withoutAuthorization({ ...backend })
  const headers: Record<string, string> = { ...shared, ...withoutAuthorization(own) }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  const lower = new Set(Object.keys(headers).map((name) => name.toLowerCase()))
  if (context.idempotencyKey !== undefined && !lower.has("idempotency-key"))
    headers["idempotency-key"] = context.idempotencyKey
  return headers
}

export const absoluteUrl = /^(?:[a-z][\d+.a-z-]*:|\/\/)/iu

const pageUrl = () => ("location" in globalThis ? globalThis.location.href : undefined)

function originOf(url: string) {
  try {
    return new URL(url, pageUrl()).origin
  } catch {
    return undefined
  }
}

/** `session` for a relative URL or one on the page's or the backend's origin, `none` for any other. */
export function uploadAuthFor(url: string, backend?: Backend): UploadAuth {
  if (!absoluteUrl.test(url)) return UploadAuth.session
  const origin = originOf(url)
  const page = pageUrl()
  const own = [
    page === undefined ? undefined : originOf(page),
    backend?.baseUrl !== undefined && absoluteUrl.test(backend.baseUrl) ? originOf(backend.baseUrl) : undefined,
  ]
  return origin !== undefined && own.includes(origin) ? UploadAuth.session : UploadAuth.none
}

/**
 * One request with upload progress, for a transport of your own: a relative URL goes to the backend client's
 * `baseUrl`, and `UploadAuth.session` (the default for the app's own origin) adds the client's headers and
 * credentials, the session's bearer token and the idempotency key. Resolves with the status, the headers and the body
 * (JSON when it parses, else text); a status outside 200–299 and `accept` rejects with a `ServiceFailure`.
 */
export async function uploadRequest(request: UploadRequest, context: UploadRequestContext): Promise<UploadResponse> {
  const { backend } = context
  const auth = request.auth ?? uploadAuthFor(request.url, backend)
  const own = request.headers ?? {}
  const session = auth === UploadAuth.session
  return sendWithProgress({
    method: request.method,
    url: backend !== undefined && !absoluteUrl.test(request.url) ? backend.url(request.url) : request.url,
    body: request.body,
    headers: session ? await sessionHeaders(context, await backend?.headers?.(), own) : own,
    signal: context.signal,
    onProgress: context.onProgress ?? (() => undefined),
    withCredentials: session && backend?.credentials === "include",
    ...(request.accept === undefined ? {} : { accept: request.accept }),
  })
}

/** A `Content-Disposition` that names the file in any language: `attachment; filename*=UTF-8''informe%20q3.pdf`. */
export function contentDisposition(name: string): string {
  const encoded = encodeURIComponent(name).replaceAll(/['()*]/gu, (char) => `%${char.charCodeAt(0).toString(16)}`)
  return `attachment; filename*=UTF-8''${encoded}`
}
