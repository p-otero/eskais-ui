import type { CallContext } from "../core/contracts.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { UploadAuth, uploadRequest, type UploadResponse } from "./request.ts"
import {
  ChunkProtocol,
  UploadTransportKind,
  type ChunkedTransport,
  type ChunkPart,
  type ChunkTarget,
  type UploadTransportContext,
} from "./transport.ts"
import { callOf, mergeHeaders, type Sending, type TransportOptions } from "./transports.ts"

const mebibyte = 1024 * 1024
const gcsUnit = 256 * 1024

type Kept = { session: unknown; parts: ChunkPart[]; offset?: number }

const isPart = (value: unknown): value is ChunkPart =>
  isRecord(value) &&
  isNumber(value.number) &&
  isNumber(value.size) &&
  (value.etag === undefined || isString(value.etag)) &&
  (value.blockId === undefined || isString(value.blockId))

function keptOf(value: unknown): Kept | undefined {
  if (!isRecord(value) || !("session" in value) || !Array.isArray(value.parts)) return undefined
  const parts = value.parts.filter(isPart)
  return { session: value.session, parts, ...(isNumber(value.offset) ? { offset: value.offset } : {}) }
}

function sessionUrl(session: unknown, protocol: ChunkProtocol): string {
  if (isRecord(session) && isString(session.url)) return session.url
  throw new TypeError(`A ${protocol} chunked upload needs start() to resolve with { url }.`)
}

/** Spec: Azure wants every block id of one blob the same length, in base64. */
const blockIdOf = (number: number) => btoa(`block-${String(number).padStart(6, "0")}`)

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0)

const withQuery = (url: string, query: string) => `${url}${url.includes("?") ? "&" : "?"}${query}`

function sizeOf(protocol: ChunkProtocol, wanted: number | undefined) {
  const size = Math.max(1, wanted ?? 8 * mebibyte)
  return protocol === ChunkProtocol.gcsResumable ? Math.ceil(size / gcsUnit) * gcsUnit : size
}

type Run = {
  transport: TransportOptions<ChunkedTransport<unknown>>
  file: File
  context: UploadTransportContext
  call: CallContext
  session: unknown
  kept: Kept
}

function partTarget(run: Run, part: ChunkPart): ChunkTarget {
  const { transport, session } = run
  if (transport.protocol === ChunkProtocol.s3)
    throw new TypeError("An s3 chunked upload needs signPart() to presign each part.")
  const blockId = encodeURIComponent(part.blockId ?? "")
  return { url: withQuery(sessionUrl(session, transport.protocol), `comp=block&blockid=${blockId}`) }
}

async function sendParts(run: Run, size: number) {
  const { transport, file, context, call, session, kept } = run
  const count = Math.max(1, Math.ceil(file.size / size))
  const stored = new Set(kept.parts.map((part) => part.number))
  const waiting = Array.from({ length: count }, (_unused, index) => index + 1).filter((n) => !stored.has(n))
  const loaded = new Map<number, number>()
  const report = () => {
    context.onProgress(sum(kept.parts.map((part) => part.size)) + sum(loaded.values()), file.size)
  }
  report()
  const azure = transport.protocol === ChunkProtocol.azureBlocks
  const one = async (number: number) => {
    const body = file.slice((number - 1) * size, number * size)
    const part: ChunkPart = { number, size: body.size, ...(azure ? { blockId: blockIdOf(number) } : {}) }
    const target = (await transport.signPart?.(session, part, call)) ?? partTarget(run, part)
    try {
      const response = await uploadRequest(
        { method: HttpMethod.put, url: target.url, body, headers: mergeHeaders(target.headers), auth: UploadAuth.none },
        {
          ...context,
          onProgress: (sent) => {
            loaded.set(number, Math.min(sent, body.size))
            report()
          },
        },
      )
      const etag = response.headers.get("etag")
      kept.parts = [...kept.parts, { ...part, ...(etag === null ? {} : { etag }) }].toSorted(
        (a, b) => a.number - b.number,
      )
      context.resume.set(kept)
    } finally {
      loaded.delete(number)
      report()
    }
  }
  let next = 0
  let failed = false
  const worker = async () => {
    while (next < waiting.length && !failed && !context.signal.aborted) {
      const number = waiting[next]!
      next += 1
      try {
        // oxlint-disable-next-line no-await-in-loop -- each lane sends one part at a time; `parallel` lanes run together
        await one(number)
      } catch (error) {
        failed = true
        throw error
      }
    }
  }
  const lanes = Math.max(1, Math.min(transport.parallel ?? 4, waiting.length))
  const settled = await Promise.allSettled(Array.from({ length: lanes }, worker))
  const rejected = settled.find((result): result is PromiseRejectedResult => result.status !== "fulfilled")
  if (rejected) throw rejected.reason
}

// Spec: a GCS resumable session answers `308` with `Range: bytes=0-N` for what it holds.
const heldBytes = (response: UploadResponse) => {
  const range = /bytes=0-(\d+)/u.exec(response.headers.get("range") ?? "")
  return range ? Number(range[1]) + 1 : 0
}

async function sendResumable(run: Run, size: number): Promise<UploadResponse> {
  const { file, context, session, kept } = run
  const url = sessionUrl(session, ChunkProtocol.gcsResumable)
  let offset = kept.offset ?? 0
  if (offset > 0) {
    const status = await context.request({
      method: HttpMethod.put,
      url,
      headers: { "content-range": `bytes */${String(file.size)}` },
      auth: UploadAuth.none,
      accept: [308],
    })
    if (status.status !== 308) return status
    offset = heldBytes(status)
  }
  for (;;) {
    const end = Math.min(file.size, offset + size)
    const from = offset
    // oxlint-disable-next-line no-await-in-loop -- Spec: a GCS resumable session takes its chunks in order
    const response = await uploadRequest(
      {
        method: HttpMethod.put,
        url,
        body: file.slice(from, end),
        headers: {
          "content-range":
            file.size === 0 ? "bytes */0" : `bytes ${String(from)}-${String(end - 1)}/${String(file.size)}`,
        },
        auth: UploadAuth.none,
        accept: [308],
      },
      { ...context, onProgress: (sent) => context.onProgress(from + sent, file.size) },
    )
    if (response.status !== 308) return response
    offset = heldBytes(response)
    context.resume.set({ ...kept, offset })
    context.onProgress(offset, file.size)
  }
}

async function commitBlocks(run: Run) {
  const { file, context, session, kept } = run
  const list = kept.parts.map((part) => `<Latest>${part.blockId ?? blockIdOf(part.number)}</Latest>`).join("")
  return context.request({
    method: HttpMethod.put,
    url: withQuery(sessionUrl(session, ChunkProtocol.azureBlocks), "comp=blocklist"),
    body: `<?xml version="1.0" encoding="utf-8"?><BlockList>${list}</BlockList>`,
    headers: {
      "content-type": "application/xml",
      ...(file.type === "" ? {} : { "x-ms-blob-content-type": file.type }),
    },
    auth: UploadAuth.none,
  })
}

export async function sendChunked<Ref>(
  transport: TransportOptions<ChunkedTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const call = callOf(context)
  const previous = keptOf(context.resume.get())
  const session = previous ? previous.session : await transport.start(file, call)
  const kept: Kept = previous ?? { session, parts: [] }
  context.resume.set(kept)
  const run: Run = { transport, file, context, call, session, kept }
  const size = sizeOf(transport.protocol, transport.partSize)
  try {
    let response: UploadResponse | undefined
    if (transport.protocol === ChunkProtocol.gcsResumable) response = await sendResumable(run, size)
    else {
      await sendParts(run, size)
      if (transport.protocol === ChunkProtocol.azureBlocks) response = await commitBlocks(run)
    }
    const ref = await transport.complete(session, { parts: kept.parts, file, response }, call)
    context.resume.clear()
    return ref
  } catch (error) {
    if (context.signal.aborted) {
      context.resume.clear()
      await Promise.resolve(transport.abort?.(session, { ...call, signal: new AbortController().signal })).catch(
        () => undefined,
      )
    }
    throw error
  }
}

/** A big file in parts straight to the store: S3 or R2 multipart, a GCS resumable session, an Azure block list. */
export function chunkedTransport<Ref, State>(
  options: TransportOptions<ChunkedTransport<Ref, State>>,
): ChunkedTransport<Ref, State> & Sending<Ref> {
  return { ...options, kind: UploadTransportKind.chunked, send: (file, context) => sendChunked(options, file, context) }
}
