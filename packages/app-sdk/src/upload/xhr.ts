import { ServiceErrorKind } from "../core/constants.ts"
import { httpServiceError, ServiceFailure, serviceError } from "../core/errors.ts"

export type XhrRequest = {
  method: string
  url: string
  body: Blob | FormData
  headers?: Readonly<Record<string, string>>
  signal: AbortSignal
  onProgress: (loaded: number, total: number | undefined) => void
}

export type XhrResponse = { status: number; body: unknown }

function parsed(text: string): unknown {
  if (text === "") return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/**
 * Sends a body with `XMLHttpRequest`, the one browser API that reports upload progress (fetch doesn't). Resolves with
 * a 2xx's status and body (JSON when it parses); rejects with a `ServiceFailure` for any other status or a network
 * error, and with an `AbortError` when `signal` aborts.
 */
export function sendWithProgress(request: XhrRequest): Promise<XhrResponse> {
  return new Promise((resolve, reject) => {
    if (request.signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    xhr.open(request.method, request.url)
    for (const [name, value] of Object.entries(request.headers ?? {})) xhr.setRequestHeader(name, value)
    xhr.upload.addEventListener("progress", (event) =>
      request.onProgress(event.loaded, event.lengthComputable ? event.total : undefined),
    )
    xhr.addEventListener("load", () => {
      request.signal.removeEventListener("abort", abort)
      const body = parsed(xhr.responseText)
      if (xhr.status >= 200 && xhr.status < 300) resolve({ status: xhr.status, body })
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
    xhr.send(request.body)
  })
}
