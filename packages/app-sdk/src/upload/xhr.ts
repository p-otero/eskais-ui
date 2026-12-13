import { ServiceErrorKind } from "../core/constants.ts"
import { httpServiceError, ServiceFailure, serviceError } from "../core/errors.ts"

export type XhrRequest = {
  method: string
  url: string
  /** None for a `HEAD` or a status query. */
  body?: Blob | FormData | string | undefined
  headers?: Readonly<Record<string, string>>
  signal: AbortSignal
  onProgress: (loaded: number, total: number | undefined) => void
  /** Sends cookies to another origin. */
  withCredentials?: boolean
  /** Statuses outside 200–299 that resolve instead of rejecting, like GCS's `308 Resume Incomplete`. */
  accept?: readonly number[]
}

export type XhrResponse = { status: number; headers: Headers; body: unknown }

function parsed(text: string): unknown {
  if (text === "") return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function headersOf(raw: string) {
  const headers = new Headers()
  for (const line of raw.split(/\r?\n/u)) {
    const colon = line.indexOf(":")
    if (colon > 0) headers.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim())
  }
  return headers
}

// Spec: fetch doesn't report upload progress; XMLHttpRequest does.
export function sendWithProgress(request: XhrRequest): Promise<XhrResponse> {
  return new Promise((resolve, reject) => {
    if (request.signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    xhr.open(request.method, request.url)
    if (request.withCredentials === true) xhr.withCredentials = true
    for (const [name, value] of Object.entries(request.headers ?? {})) xhr.setRequestHeader(name, value)
    xhr.upload.addEventListener("progress", (event) =>
      request.onProgress(event.loaded, event.lengthComputable ? event.total : undefined),
    )
    xhr.addEventListener("load", () => {
      request.signal.removeEventListener("abort", abort)
      const body = parsed(xhr.responseText)
      const ok = (xhr.status >= 200 && xhr.status < 300) || request.accept?.includes(xhr.status) === true
      if (ok) resolve({ status: xhr.status, headers: headersOf(xhr.getAllResponseHeaders()), body })
      else reject(new ServiceFailure(httpServiceError(xhr.status, body, xhr.statusText)))
    })
    xhr.addEventListener("error", () => {
      request.signal.removeEventListener("abort", abort)
      reject(new ServiceFailure(serviceError(ServiceErrorKind.network, "The upload couldn't reach the server.")))
    })
    xhr.addEventListener("abort", () => {
      request.signal.removeEventListener("abort", abort)
      reject(new DOMException("Aborted", "AbortError"))
    })
    request.signal.addEventListener("abort", abort, { once: true })
    xhr.send(request.body ?? null)
  })
}
