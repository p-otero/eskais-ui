import type { Backend } from "../backend/backend.ts"
import type { CallContext } from "../core/contracts.ts"
import type { HttpMethod } from "../services/rest-service.ts"
import type { Session } from "../session/session.ts"
import type { UploadAuth, UploadRequest, UploadResponse } from "./request.ts"

export const UploadTransportKind = {
  signedUrl: "signed-url",
  multipart: "multipart",
  raw: "raw",
  custom: "custom",
  signedPost: "signed-post",
  chunked: "chunked",
  tus: "tus",
  inline: "inline",
} as const
export type UploadTransportKind = (typeof UploadTransportKind)[keyof typeof UploadTransportKind]

/** How `chunked` talks to the store: S3 or R2 multipart, a GCS resumable session, an Azure block list. */
export const ChunkProtocol = { s3: "s3", gcsResumable: "gcs-resumable", azureBlocks: "azure-blocks" } as const
export type ChunkProtocol = (typeof ChunkProtocol)[keyof typeof ChunkProtocol]

/** What `inline` keeps: the data URL itself, or `{ name, type, size, data }` with the bytes in base64. */
export const InlineEncoding = { dataUrl: "data-url", base64: "base64" } as const
export type InlineEncoding = (typeof InlineEncoding)[keyof typeof InlineEncoding]

/**
 * `onProgress` takes bytes; `target` is the queue's when the file was added (the record it belongs to); `backend` is
 * the upload's, for `uploadRequest`.
 */
export type UploadSendContext = CallContext & {
  onProgress: (loaded: number, total?: number) => void
  target?: unknown
  backend?: Backend | undefined
  /** Where `chunked` and `tus` keep their session between tries; `upload.send` makes one when it's missing. */
  resume?: UploadResume | undefined
}

/**
 * What every transport's `send` gets: `request` is `uploadRequest` with this context (progress, the backend client,
 * the session as `UploadAuth` says), and `resume` keeps a state across the tries of one file.
 */
export type UploadTransportContext = UploadSendContext & {
  request(request: UploadRequest): Promise<UploadResponse>
  resume: UploadResume
}

/**
 * A state kept for one file across its tries, and across reloads with the upload's `resume` store: a multipart
 * upload's id and the parts already stored. It holds JSON.
 */
export type UploadResume = {
  get(): unknown
  set(state: unknown): void
  clear(): void
}

export type UploadRemoveContext = {
  signal?: AbortSignal | undefined
  session?: Session | undefined
}

/** What `remove` gets: `request` is `uploadRequest` with the upload's backend and the session. */
export type UploadTransportRemoveContext = CallContext & {
  backend?: Backend | undefined
  request(request: UploadRequest): Promise<UploadResponse>
}

/**
 * The one contract every transport keeps: `send` stores one file and resolves with its reference, and `remove`
 * deletes a stored one that no record kept. The built-in factories (`signedUrlTransport`…) return both; a literal
 * object of a built-in kind gets its `send` from the kind.
 */
export type UploadTransportBase<Ref> = {
  send?(file: File, context: UploadTransportContext): Promise<Ref>
  /**
   * Deletes a file this field sent that the form never saved: dropped from the field, replaced, or left in a form
   * that closed without saving. The robust way is still a temporary prefix the server moves on save.
   */
  remove?(ref: Ref, context: UploadTransportRemoveContext): Promise<void>
}

export type SignedTarget<Ref> = {
  url: string
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post
  /**
   * Over `Content-Type: file.type`. Azure's Put Blob needs `x-ms-blob-type: BlockBlob`, added for a
   * `*.blob.core.windows.net` URL; a custom domain returns it here.
   */
  headers?: Readonly<Record<string, string>>
  ref: Ref
}

export type SignedUrlTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.signedUrl
  sign(file: File, context: CallContext): Promise<SignedTarget<Ref>>
  /** After the store answers: confirm with the backend (`POST /api/uploads/{id}/complete`) or read the answer. */
  complete?(target: SignedTarget<Ref>, result: UploadResult, context: CallContext): Promise<Ref> | Ref
}

/** What the store answered for one file: the response and the file it took. */
export type UploadResult = { response: UploadResponse; file: File }

/** An S3 or R2 presigned POST (`createPresignedPost`): the policy's fields go before the file. */
export type SignedPostTarget<Ref> = {
  url: string
  fields: Readonly<Record<string, string>>
  /** Default `file`. */
  field?: string
  ref: Ref
}

export type SignedPostTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.signedPost
  sign(file: File, context: CallContext): Promise<SignedPostTarget<Ref>>
  complete?(target: SignedPostTarget<Ref>, result: UploadResult, context: CallContext): Promise<Ref> | Ref
}

/** A part's value: text, a file, or `{ json }`, sent as an `application/json` part (Spring's `@RequestPart` DTO). */
export type MultipartValue = string | Blob | { json: unknown }

export type MultipartTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.multipart
  url: string | ((file: File, target: unknown) => string)
  /** Default `POST`. */
  method?: typeof HttpMethod.post | typeof HttpMethod.put
  /** Default `file`. */
  field?: string
  /** Sent before the file. */
  fields?: (file: File, target: unknown) => Readonly<Record<string, MultipartValue>>
  /** By the URL's origin by default: `session` for the app's own, `none` for another (see `UploadAuth`). */
  auth?: UploadAuth
  /** With `UploadAuth.session`, `session.token()` goes as `Authorization: Bearer …`, the key as `Idempotency-Key`. */
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

/**
 * The file itself as the body, with its type as `Content-Type`: `PUT /api/products/7/image`. `read` turns the answer
 * into the reference, which may be the updated record.
 */
export type RawTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.raw
  /** `target` is what the field or `useUpload` was given: the record's id. */
  url: string | ((file: File, target: unknown) => string)
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post | typeof HttpMethod.patch
  /** By the URL's origin by default: `session` for the app's own, `none` for another (see `UploadAuth`). */
  auth?: UploadAuth
  /**
   * With `UploadAuth.session`, `session.token()` goes as `Authorization: Bearer …`, the key as `Idempotency-Key`. The
   * file's name goes here when the server wants it: `{ "content-disposition": contentDisposition(file.name) }`.
   */
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

export type CustomTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.custom
  send(file: File, context: UploadTransportContext): Promise<Ref>
}

/** Where one part goes: a presigned `UploadPart` URL, or an Azure `comp=block` URL. */
export type ChunkTarget = { url: string; headers?: Readonly<Record<string, string>> }

/** One stored part: S3's `ETag`, Azure's block id. Numbers start at 1. */
export type ChunkPart = { number: number; size: number; etag?: string; blockId?: string }

export type ChunkedResult = { parts: readonly ChunkPart[]; file: File; response?: UploadResponse | undefined }

/**
 * A big file in parts, to the store itself. `start` asks your backend to open the upload (S3's
 * `CreateMultipartUpload`, a GCS resumable session started with the page's `Origin`, an Azure SAS URL) and resolves
 * with a JSON session; GCS and Azure need its `url`. A retry sends only the parts that aren't stored.
 */
export type ChunkedTransport<Ref, State = unknown> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.chunked
  protocol: ChunkProtocol
  /** In bytes, 8 MiB by default. S3 wants 5 MiB or more but the last; GCS rounds up to a multiple of 256 KiB. */
  partSize?: number
  /** Parts in flight, 4 by default; GCS sends one after another. */
  parallel?: number
  start(file: File, context: CallContext): Promise<State>
  /** S3: presign `UploadPart` for this part. Azure: by default the session's `url` with `comp=block`. */
  signPart?(session: State, part: ChunkPart, context: CallContext): Promise<ChunkTarget> | ChunkTarget
  /**
   * S3: `CompleteMultipartUpload` with the parts. GCS: read the last chunk's `response`. Azure: the block list is
   * already committed. Resolves with the reference.
   */
  complete(session: State, result: ChunkedResult, context: CallContext): Promise<Ref> | Ref
  /** On cancel: S3's `AbortMultipartUpload`. GCS and Azure sessions expire on their own. */
  abort?(session: State, context: CallContext): Promise<void> | void
}

/** tus 1.0 (core, creation, termination): Supabase's resumable endpoint, tusd, any tus server. */
export type TusTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.tus
  endpoint: string
  /** One `PATCH` for the whole file by default. */
  chunkSize?: number
  /** `filename` and `filetype` by default. */
  metadata?: (file: File, target: unknown) => Readonly<Record<string, string>>
  headers?: (
    context: CallContext,
    file: File,
  ) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  auth?: UploadAuth
  /** The reference: `tusTransport` makes it the upload's URL when this is left out. */
  read(location: string, file: File): Ref
}

/** A file read into the record: a legacy API that takes it in the JSON body. */
export type InlineFile = { name: string; type: string; size: number; data: string }

export type InlineTransport<Ref> = UploadTransportBase<Ref> & {
  kind: typeof UploadTransportKind.inline
  /** `dataUrl` resolves with a `data:` URL, `base64` with an `InlineFile`. */
  encoding: InlineEncoding
  /** In bytes, 1 MB by default: base64 adds a third, and JSON bodies have limits. */
  maxSize?: number
  /** The reference from what was read: `inlineTransport` keeps it as it is when this is left out. */
  read(value: string | InlineFile, file: File): Ref
}

export type UploadTransport<Ref> =
  | SignedUrlTransport<Ref>
  | MultipartTransport<Ref>
  | RawTransport<Ref>
  | CustomTransport<Ref>
  | SignedPostTransport<Ref>
  | ChunkedTransport<Ref>
  | TusTransport<Ref>
  | InlineTransport<Ref>
