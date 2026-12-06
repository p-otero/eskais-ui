import type { CallContext } from "../core/contracts.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { dataLabelsEn, type UploadLabels } from "../core/data-labels.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { isMessageRef, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import { format } from "../i18n/fmt.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { createUploadQueue, type UploadQueue, type UploadQueueOptions } from "./queue.ts"
import { sendWithProgress } from "./xhr.ts"
import type { AnyResource } from "../resource/resource-types.ts"

export const UploadTransportKind = {
  signedUrl: "signed-url",
  multipart: "multipart",
  raw: "raw",
  custom: "custom",
} as const
export type UploadTransportKind = (typeof UploadTransportKind)[keyof typeof UploadTransportKind]

export const UploadIssueCode = {
  type: "file-type",
  size: "file-too-large",
  count: "too-many-files",
  invalid: "invalid",
} as const
export type UploadIssueCode = (typeof UploadIssueCode)[keyof typeof UploadIssueCode]

/** `onProgress` takes bytes; `target` is the queue's when the file was added (the record it belongs to). */
export type UploadSendContext = CallContext & { onProgress: (loaded: number, total?: number) => void; target?: unknown }

export type SignedTarget<Ref> = {
  url: string
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post
  headers?: Readonly<Record<string, string>>
  ref: Ref
}

export type SignedUrlTransport<Ref> = {
  kind: typeof UploadTransportKind.signedUrl
  sign(file: File, context: CallContext): Promise<SignedTarget<Ref>>
}

export type MultipartTransport<Ref> = {
  kind: typeof UploadTransportKind.multipart
  url: string | ((file: File, target: unknown) => string)
  /** Default `file`. */
  field?: string
  fields?: (file: File) => Readonly<Record<string, string>>
  /** `session.token()` is sent as `Authorization: Bearer …`, the idempotency key as `Idempotency-Key`. */
  headers?: (context: CallContext) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

/**
 * The file itself as the body, with its type as `Content-Type`: `PUT /api/products/7/image`. `read` turns the answer
 * into the reference, which may be the updated record.
 */
export type RawTransport<Ref> = {
  kind: typeof UploadTransportKind.raw
  /** `target` is what the field or `useUpload` was given: the record's id. */
  url: string | ((file: File, target: unknown) => string)
  /** Default `PUT`. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post | typeof HttpMethod.patch
  /** `session.token()` is sent as `Authorization: Bearer …`, the idempotency key as `Idempotency-Key`. */
  headers?: (context: CallContext) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** `body` is JSON when it parses, else text. */
  read(body: unknown, file: File): Ref
}

export type CustomTransport<Ref> = {
  kind: typeof UploadTransportKind.custom
  send(file: File, context: UploadSendContext): Promise<Ref>
}

export type UploadTransport<Ref> =
  | SignedUrlTransport<Ref>
  | MultipartTransport<Ref>
  | RawTransport<Ref>
  | CustomTransport<Ref>

export type UploadedFile = { name: string; url?: string; size?: number; type?: string }

export type UploadOptions<Ref> = {
  /** As a file input's `accept`: `.pdf`, `application/pdf`, `image/*`. */
  accept?: readonly string[]
  /** In bytes, after `transform`. */
  maxSize?: number
  /** Counts the files the field already holds; 1 makes it a single file. */
  maxFiles?: number
  /** Runs after the type and size checks. */
  validate?(file: File): boolean | TextRefusal
  transform?(file: File, context: { signal: AbortSignal }): Promise<File | Blob> | File | Blob
  transport: UploadTransport<Ref>
  /** One idempotency key for every try. 2 retries by default; `false` for none. */
  retry?: RetryOptions | false
  /** Default 3. */
  concurrency?: number
  /** A URL string or `{ url, name }` reads as it is by default. */
  describe?(ref: Ref): UploadedFile
  /**
   * The transport answers with a record of this resource (an image `PUT` that returns the product): `useUpload` and
   * `ResourceUpload` write it into the resource's cache.
   */
  resource?: () => AnyResource
  /**
   * This upload's own sentence for a refused file, over the catalog's `upload.issues.*`: `msg("products.imageType")`
   * for "Image must be PNG, JPEG or WebP.". A message gets `{ file, max }`: the file's name and the size or count limit.
   */
  issues?: Readonly<Partial<Record<UploadIssueCode, Text>>>
}

/** `message` is in the language of the labels it was checked with. */
export type UploadIssue = { code: UploadIssueCode; file: string; message: string }

export type UploadCheckOptions = {
  /** Counts toward `maxFiles`. */
  existing?: number
  locale?: Locale
  /** From `locale`, or English, by default. */
  labels?: UploadLabels
  /** The BCP 47 code sizes format with. */
  code?: string
}

export type UploadCheck = { accepted: File[]; rejected: UploadIssue[] }

export type Upload<Ref> = {
  readonly options: UploadOptions<Ref>
  readonly accept: readonly string[]
  readonly multiple: boolean
  readonly concurrency: number
  /** The size is checked here only when there's no `transform`. */
  check(files: readonly File[], options?: UploadCheckOptions): UploadCheck
  /** `undefined` when it fits. */
  checkSize(file: Blob & { name?: string }, options?: UploadCheckOptions): UploadIssue | undefined
  /** Runs `transform` and the transport once, without retry. */
  prepare(file: File, signal: AbortSignal): Promise<File>
  send(file: File, context: UploadSendContext): Promise<Ref>
  describe(ref: Ref): UploadedFile
  queue(options?: UploadQueueOptions<Ref>): UploadQueue<Ref>
}

function matches(file: { name: string; type: string }, accept: readonly string[]) {
  if (accept.length === 0) return true
  const name = file.name.toLowerCase()
  const type = file.type.toLowerCase()
  return accept.some((rule) => {
    const wanted = rule.trim().toLowerCase()
    if (wanted.startsWith(".")) return name.endsWith(wanted)
    if (wanted.endsWith("/*")) return type.startsWith(wanted.slice(0, -1))
    return type === wanted
  })
}

/** In `code`'s language, English by default, the same on every machine: "5 MB". */
export function fileSizeText(bytes: number, code = "en"): string {
  return format(code).fileSize(bytes)
}

function labelsOf(options: UploadCheckOptions) {
  return options.labels ?? (options.locale ? dataLabelsOf(options.locale).upload : dataLabelsEn.upload)
}

function asFile(made: File | Blob, from: File) {
  if (made instanceof File) return made
  return new File([made], from.name, { type: made.type === "" ? from.type : made.type, lastModified: Date.now() })
}

/** A URL's last segment is its name; an object gives `name` and `url` (or `src`, `path`). */
export function uploadedFileOf(ref: unknown): UploadedFile {
  if (isString(ref)) {
    const path = ref.split(/[?#]/u)[0] ?? ref
    return { name: decodeURIComponent(path.split("/").findLast(Boolean) ?? ref), url: ref }
  }
  if (!isRecord(ref)) return { name: String(ref) }
  const url = [ref.url, ref.src, ref.href].find(isString)
  const path = isString(ref.path) ? ref.path : undefined
  const named = [ref.name, ref.fileName, ref.filename].find(isString)
  const located = url ?? path
  return {
    name: named ?? (located === undefined ? "" : uploadedFileOf(located).name),
    ...(url === undefined ? {} : { url }),
    ...(isNumber(ref.size) ? { size: ref.size } : {}),
    ...(isString(ref.type) ? { type: ref.type } : isString(ref.contentType) ? { type: ref.contentType } : {}),
  }
}

async function authHeaders(context: CallContext, own: Readonly<Record<string, string>>) {
  const headers: Record<string, string> = { ...own }
  const lower = new Set(Object.keys(headers).map((name) => name.toLowerCase()))
  const token = await context.session?.token?.()
  if (token !== undefined && !lower.has("authorization")) headers.authorization = `Bearer ${token}`
  if (context.idempotencyKey !== undefined && !lower.has("idempotency-key"))
    headers["idempotency-key"] = context.idempotencyKey
  return headers
}

async function sendBy<Ref>(transport: UploadTransport<Ref>, file: File, context: UploadSendContext): Promise<Ref> {
  const { onProgress, signal } = context
  switch (transport.kind) {
    case UploadTransportKind.custom:
      return transport.send(file, context)
    case UploadTransportKind.signedUrl: {
      const target = await transport.sign(file, {
        signal,
        session: context.session,
        idempotencyKey: context.idempotencyKey,
      })
      await sendWithProgress({
        method: target.method ?? HttpMethod.put,
        url: target.url,
        body: file,
        headers: { ...(file.type === "" ? {} : { "content-type": file.type }), ...target.headers },
        signal,
        onProgress,
      })
      return target.ref
    }
    case UploadTransportKind.multipart: {
      const form = new FormData()
      for (const [name, value] of Object.entries(transport.fields?.(file) ?? {})) form.append(name, value)
      form.append(transport.field ?? "file", file, file.name)
      const url = isFunction(transport.url) ? transport.url(file, context.target) : transport.url
      const response = await sendWithProgress({
        method: HttpMethod.post,
        url,
        body: form,
        headers: await authHeaders(context, (await transport.headers?.(context)) ?? {}),
        signal,
        onProgress,
      })
      return transport.read(response.body, file)
    }
    case UploadTransportKind.raw: {
      const url = isFunction(transport.url) ? transport.url(file, context.target) : transport.url
      const own = (await transport.headers?.(context)) ?? {}
      const response = await sendWithProgress({
        method: transport.method ?? HttpMethod.put,
        url,
        body: file,
        headers: await authHeaders(context, { ...(file.type === "" ? {} : { "content-type": file.type }), ...own }),
        signal,
        onProgress,
      })
      return transport.read(response.body, file)
    }
    default:
      return unknownTransport(transport)
  }
}

function unknownTransport(transport: never): never {
  throw new TypeError(`Unknown upload transport: ${JSON.stringify(transport)}`)
}

function ownIssue(text: Text | undefined, locale: Locale | undefined, values: Readonly<Record<string, unknown>>) {
  if (text === undefined) return undefined
  if (!isMessageRef(text)) return resolveText(text, locale)
  return locale ? locale.t(text.key, { ...values, ...text.values }) : text.key
}

/** A record keeps the reference the transport resolves with, never the bytes. */
export function defineUpload<Ref>(options: UploadOptions<Ref>): Upload<Ref> {
  const accept = options.accept ?? []
  const maxFiles = options.maxFiles
  const upload: Upload<Ref> = {
    options,
    accept,
    multiple: maxFiles !== 1,
    concurrency: Math.max(1, options.concurrency ?? 3),
    check(files, checking = {}) {
      const labels = labelsOf(checking)
      const accepted: File[] = []
      const rejected: UploadIssue[] = []
      let held = checking.existing ?? 0
      for (const file of files) {
        const issue = (code: UploadIssueCode, message: string, max?: number | string) =>
          rejected.push({
            code,
            file: file.name,
            message: ownIssue(options.issues?.[code], checking.locale, { file: file.name, max }) ?? message,
          })
        if (!matches(file, accept)) issue(UploadIssueCode.type, labels.issues.type(file.name))
        else if (options.transform === undefined && options.maxSize !== undefined && file.size > options.maxSize) {
          const max = fileSizeText(options.maxSize, checking.code)
          issue(UploadIssueCode.size, labels.issues.size(file.name, max), max)
        } else if (maxFiles !== undefined && held >= maxFiles)
          issue(UploadIssueCode.count, labels.issues.count(file.name, maxFiles, checking.code), maxFiles)
        else {
          const verdict = options.validate?.(file) ?? true
          if (verdict === true) {
            accepted.push(file)
            held += 1
          } else if (verdict === false) issue(UploadIssueCode.invalid, labels.issues.invalid(file.name))
          else
            rejected.push({
              code: UploadIssueCode.invalid,
              file: file.name,
              message: resolveText(verdict.reason, checking.locale),
            })
        }
      }
      return { accepted, rejected }
    },
    checkSize(file, checking = {}) {
      if (options.maxSize === undefined || file.size <= options.maxSize) return undefined
      const name = file.name ?? ""
      const max = fileSizeText(options.maxSize, checking.code)
      const message =
        ownIssue(options.issues?.[UploadIssueCode.size], checking.locale, { file: name, max }) ??
        labelsOf(checking).issues.size(name, max)
      return { code: UploadIssueCode.size, file: name, message }
    },
    async prepare(file, signal) {
      if (!options.transform) return file
      return asFile(await options.transform(file, { signal }), file)
    },
    send: (file, context) => sendBy(options.transport, file, context),
    describe: (ref) => (options.describe ? options.describe(ref) : uploadedFileOf(ref)),
    queue: (queueOptions) => createUploadQueue(upload, queueOptions),
  }
  return upload
}
