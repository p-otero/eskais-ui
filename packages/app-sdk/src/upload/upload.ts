import type { CallContext } from "../core/contracts.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { dataLabelsEn, type UploadLabels } from "../core/data-labels.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { resolveText, type Locale, type TextRefusal } from "../i18n/locale.ts"
import { HttpMethod } from "../services/rest-service.ts"
import { createUploadQueue, type UploadQueue, type UploadQueueOptions } from "./queue.ts"
import { sendWithProgress } from "./xhr.ts"

/** How a file reaches storage. */
export const UploadTransportKind = { signedUrl: "signed-url", multipart: "multipart", custom: "custom" } as const
export type UploadTransportKind = (typeof UploadTransportKind)[keyof typeof UploadTransportKind]

/** Why a file wasn't added. */
export const UploadIssueCode = {
  type: "file-type",
  size: "file-too-large",
  count: "too-many-files",
  invalid: "invalid",
} as const
export type UploadIssueCode = (typeof UploadIssueCode)[keyof typeof UploadIssueCode]

/** A call's context while a file is sent: report progress in bytes, and stop when `signal` aborts. */
export type UploadSendContext = CallContext & { onProgress: (loaded: number, total?: number) => void }

/** Where the service says to send a file, and the reference the record keeps once it's there. */
export type SignedTarget<Ref> = {
  url: string
  /** `PUT` by default. */
  method?: typeof HttpMethod.put | typeof HttpMethod.post
  headers?: Readonly<Record<string, string>>
  ref: Ref
}

/** Asks the app's service for a signed URL (S3, GCS, R2…), then sends the file there with progress. */
export type SignedUrlTransport<Ref> = {
  kind: typeof UploadTransportKind.signedUrl
  sign(file: File, context: CallContext): Promise<SignedTarget<Ref>>
}

/** Posts the file as `multipart/form-data` to an endpoint of the app's, which answers with the reference. */
export type MultipartTransport<Ref> = {
  kind: typeof UploadTransportKind.multipart
  url: string | ((file: File) => string)
  /** The form field of the file; `file` by default. */
  field?: string
  /** More form fields: a folder, the record's id. */
  fields?: (file: File) => Readonly<Record<string, string>>
  /** Headers for the request; `session.token()` becomes `Authorization: Bearer …`, the key `Idempotency-Key`. */
  headers?: (context: CallContext) => Readonly<Record<string, string>> | Promise<Readonly<Record<string, string>>>
  /** The reference in the response's body (JSON when it parses): `(body) => body.url`. */
  read(body: unknown, file: File): Ref
}

/** Sends the file your way: Firebase Storage's `uploadBytesResumable`, a tus client, your SDK. */
export type CustomTransport<Ref> = {
  kind: typeof UploadTransportKind.custom
  send(file: File, context: UploadSendContext): Promise<Ref>
}

export type UploadTransport<Ref> = SignedUrlTransport<Ref> | MultipartTransport<Ref> | CustomTransport<Ref>

/** A stored file as a person sees it: its name, and where to open it. */
export type UploadedFile = { name: string; url?: string; size?: number; type?: string }

export type UploadOptions<Ref> = {
  /** What it takes, as a file input's `accept`: extensions (`.pdf`), media types (`application/pdf`) or `image/*`. */
  accept?: readonly string[]
  /** The most bytes a file may have once `transform` has run. */
  maxSize?: number
  /** The most files a field holds, counting the ones it has; 1 makes it a single file. */
  maxFiles?: number
  /** Your own check, after type and size: `false`, or a refusal with the reason a person reads. */
  validate?(file: File): boolean | TextRefusal
  /** Work in the browser before sending: compress an image, convert HEIC. Bring your own codec. */
  transform?(file: File, context: { signal: AbortSignal }): Promise<File | Blob> | File | Blob
  transport: UploadTransport<Ref>
  /** Retries a failed send with backoff, with one idempotency key for every try: 2 by default, `false` for none. */
  retry?: RetryOptions | false
  /** Files sent at once; 3 by default. */
  concurrency?: number
  /** How a stored reference shows; a URL string or `{ url, name }` reads as it is by default. */
  describe?(ref: Ref): UploadedFile
}

/** A file left out, and why, in the language of the labels it was checked with. */
export type UploadIssue = { code: UploadIssueCode; file: string; message: string }

export type UploadCheckOptions = {
  /** Files already held: they count toward `maxFiles`. */
  existing?: number
  locale?: Locale
  /** The text of the issues; from `locale`, or English, by default. */
  labels?: UploadLabels
  /** The BCP 47 code sizes format with. */
  code?: string
}

export type UploadCheck = { accepted: File[]; rejected: UploadIssue[] }

export type Upload<Ref> = {
  readonly options: UploadOptions<Ref>
  readonly accept: readonly string[]
  /** Whether it holds more than one file. */
  readonly multiple: boolean
  readonly concurrency: number
  /** Checks files before they're sent: type, size (when there's no `transform`), count and `validate`. */
  check(files: readonly File[], options?: UploadCheckOptions): UploadCheck
  /** The size check on what `transform` made, or `undefined` when it fits. */
  checkSize(file: Blob & { name?: string }, options?: UploadCheckOptions): UploadIssue | undefined
  /** Runs `transform`, then the transport, once: no retry. */
  prepare(file: File, signal: AbortSignal): Promise<File>
  send(file: File, context: UploadSendContext): Promise<Ref>
  describe(ref: Ref): UploadedFile
  /** A queue that sends files `concurrency` at a time, with progress, cancel and retry per file. */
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

const byteUnits = ["byte", "kilobyte", "megabyte", "gigabyte"] as const

/** Bytes as a person reads them, in `code`'s language: "5 MB". */
export function fileSizeText(bytes: number, code?: string): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < byteUnits.length - 1) {
    value /= 1000
    unit += 1
  }
  return new Intl.NumberFormat(code, {
    style: "unit",
    unit: byteUnits[unit],
    unitDisplay: "short",
    maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0,
  }).format(value)
}

function labelsOf(options: UploadCheckOptions) {
  return options.labels ?? (options.locale ? dataLabelsOf(options.locale).upload : dataLabelsEn.upload)
}

function asFile(made: File | Blob, from: File) {
  if (made instanceof File) return made
  return new File([made], from.name, { type: made.type === "" ? from.type : made.type, lastModified: Date.now() })
}

/** A stored reference as a file: a URL's last segment, or an object's `name` and `url` (or `src`, `path`). */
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
      const url = isFunction(transport.url) ? transport.url(file) : transport.url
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
    default:
      return unknownTransport(transport)
  }
}

function unknownTransport(transport: never): never {
  throw new TypeError(`Unknown upload transport: ${JSON.stringify(transport)}`)
}

/**
 * Declares how a field's files are checked and stored: what it takes (`accept`, `maxSize`, `maxFiles`, `validate`),
 * what runs in the browser first (`transform`), and the transport (a signed URL, a multipart POST or your own
 * `send`), with progress, cancel and retry with backoff per file. A record keeps the reference the transport
 * resolves with, never the bytes.
 */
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
        const issue = (code: UploadIssueCode, message: string) => rejected.push({ code, file: file.name, message })
        if (!matches(file, accept)) issue(UploadIssueCode.type, labels.issues.type(file.name))
        else if (options.transform === undefined && options.maxSize !== undefined && file.size > options.maxSize)
          issue(UploadIssueCode.size, labels.issues.size(file.name, fileSizeText(options.maxSize, checking.code)))
        else if (maxFiles !== undefined && held >= maxFiles)
          issue(UploadIssueCode.count, labels.issues.count(file.name, maxFiles, checking.code))
        else {
          const verdict = options.validate?.(file) ?? true
          if (verdict === true) {
            accepted.push(file)
            held += 1
          } else
            issue(
              UploadIssueCode.invalid,
              verdict === false ? labels.issues.invalid(file.name) : resolveText(verdict.reason, checking.locale),
            )
        }
      }
      return { accepted, rejected }
    },
    checkSize(file, checking = {}) {
      if (options.maxSize === undefined || file.size <= options.maxSize) return undefined
      const name = file.name ?? ""
      const message = labelsOf(checking).issues.size(name, fileSizeText(options.maxSize, checking.code))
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
