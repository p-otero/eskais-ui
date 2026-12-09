import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isRecord, isString } from "../core/guards.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { UploadMethod, uploadRequest, type UploadAuth, type UploadRequest } from "./request.ts"
import {
  UploadTransportKind,
  type TusTransport,
  type UploadTransportContext,
  type UploadTransportRemoveContext,
} from "./transport.ts"
import { callOf, type Sending, type TransportOptions } from "./transports.ts"

const tusVersion = { "tus-resumable": "1.0.0" }

function base64Of(text: string) {
  let binary = ""
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

// Spec: `Upload-Metadata` is `key base64(value)` pairs, separated by commas.
const metadataHeader = (metadata: Readonly<Record<string, string>>) =>
  Object.entries(metadata)
    .map(([key, value]) => `${key} ${base64Of(value)}`)
    .join(",")

const offsetOf = (headers: Headers) => {
  const raw = headers.get("upload-offset")
  const offset = Number(raw)
  return raw !== null && Number.isFinite(offset) && offset >= 0 ? offset : undefined
}

const tusFailure = (message: string) => new ServiceFailure(serviceError(ServiceErrorKind.server, message))

function absolute(location: string, endpoint: string) {
  try {
    return new URL(location, new URL(endpoint, "location" in globalThis ? globalThis.location.href : undefined)).href
  } catch {
    return location
  }
}

type Sent<Ref> = {
  transport: TransportOptions<TusTransport<Ref>>
  file: File
  context: UploadTransportContext
  own: Readonly<Record<string, string>>
  auth: { auth?: UploadAuth }
}

async function sendFrom<Ref>(location: string, start: number, { transport, file, context, own, auth }: Sent<Ref>) {
  const chunk = Math.max(1, transport.chunkSize ?? Number.POSITIVE_INFINITY)
  let offset = start
  while (offset < file.size) {
    const from = offset
    // oxlint-disable-next-line no-await-in-loop -- Spec: tus takes a file's chunks in order, each at the last offset
    const response = await uploadRequest(
      {
        method: HttpMethod.patch,
        url: location,
        body: file.slice(from, Math.min(file.size, from + chunk)),
        headers: { ...own, "upload-offset": String(from), "content-type": "application/offset+octet-stream" },
        ...auth,
      },
      { ...context, onProgress: (sent) => context.onProgress(from + sent, file.size) },
    )
    const next = offsetOf(response.headers)
    if (next === undefined || next <= from) throw tusFailure("The tus server didn't say how much it holds.")
    offset = next
  }
}

async function terminate(ref: unknown, context: UploadTransportRemoveContext) {
  if (!isString(ref)) return
  await context.request({ method: HttpMethod.delete, url: ref, headers: tusVersion })
}

async function offsetHeld<Ref>(location: string, sent: Sent<Ref>) {
  const head = await sent.context
    .request({ method: UploadMethod.head, url: location, headers: sent.own, ...sent.auth })
    .catch(() => undefined)
  return head === undefined ? undefined : offsetOf(head.headers)
}

export async function sendTus<Ref>(
  transport: TransportOptions<TusTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const call = callOf(context)
  const own = { ...(await transport.headers?.(call, file)), ...tusVersion }
  const sent: Sent<Ref> = {
    transport,
    file,
    context,
    own,
    auth: transport.auth === undefined ? {} : { auth: transport.auth },
  }
  const kept = context.resume.get()
  const previous = isRecord(kept) && isString(kept.location) ? kept.location : undefined
  const held = previous === undefined ? undefined : await offsetHeld(previous, sent)
  let location = held === undefined ? undefined : previous
  if (location === undefined) {
    const metadata = transport.metadata?.(file, context.target) ?? { filename: file.name, filetype: file.type }
    const created = await context.request({
      method: HttpMethod.post,
      url: transport.endpoint,
      headers: { ...own, "upload-length": String(file.size), "upload-metadata": metadataHeader(metadata) },
      ...sent.auth,
    })
    const header = created.headers.get("location")
    if (header === null) throw tusFailure("The tus server gave the upload no Location.")
    location = absolute(header, transport.endpoint)
    context.resume.set({ location })
  }
  try {
    await sendFrom(location, held ?? 0, sent)
  } catch (error) {
    if (context.signal.aborted) {
      context.resume.clear()
      const signal = new AbortController().signal
      const settle = {
        ...call,
        signal,
        request: (request: UploadRequest) => uploadRequest(request, { ...context, signal }),
      }
      await terminate(location, settle).catch(() => undefined)
    }
    throw error
  }
  context.resume.clear()
  return transport.read(location, file)
}

type TusOptions<Ref> = TransportOptions<TusTransport<Ref>>

/**
 * tus 1.0 with creation and termination, no dependency: a retry resumes from the server's offset and a cancel deletes
 * the upload. Without `read` the reference is the upload's URL, and `remove` deletes it too.
 */
export function tusTransport(options: Omit<TusOptions<string>, "read">): TusTransport<string> & Sending<string>
export function tusTransport<Ref>(options: TusOptions<Ref>): TusTransport<Ref> & Sending<Ref>
export function tusTransport(
  options: Omit<TusOptions<unknown>, "read"> & Partial<Pick<TusOptions<unknown>, "read">>,
): TusTransport<unknown> & Sending<unknown> {
  const own = options.read
  const transport: TusOptions<unknown> = { ...options, read: own ?? ((location) => location) }
  const remove = options.remove ?? (own ? undefined : terminate)
  return {
    ...transport,
    kind: UploadTransportKind.tus,
    send: (file, context) => sendTus(transport, file, context),
    ...(remove === undefined ? {} : { remove }),
  }
}
