import type { Backend } from "../backend/backend.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import type { UploadLabels } from "../core/data-labels.ts"
import { localeOr } from "../i18n/app-locale.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { isMessageRef, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import { format } from "../i18n/fmt.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { sendChunked } from "./chunked.ts"
import { inlineDefaultMax, sendInline } from "./inline.ts"
import { createUploadQueue, type UploadQueue, type UploadQueueOptions } from "./queue.ts"
import { uploadRequest } from "./request.ts"
import { memoryResume, type UploadResumeStore } from "./resume.ts"
import {
  UploadTransportKind,
  type UploadRemoveContext,
  type UploadSendContext,
  type UploadTransport,
  type UploadTransportContext,
} from "./transport.ts"
import { sendMultipart, sendRaw, sendSignedPost, sendSignedUrl } from "./transports.ts"
import { sendTus } from "./tus.ts"

export const UploadIssueCode = {
  type: "file-type",
  size: "file-too-large",
  count: "too-many-files",
  invalid: "invalid",
} as const
export type UploadIssueCode = (typeof UploadIssueCode)[keyof typeof UploadIssueCode]

/** The words of an upload field that an upload may give its own: `defineUpload({ labels })`. */
export const UploadLabel = {
  drop: "drop",
  browse: "browse",
  remove: "remove",
  retry: "retry",
  cancel: "cancel",
} as const
export type UploadLabel = (typeof UploadLabel)[keyof typeof UploadLabel]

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
  /**
   * The app's backend client (`createBackendClient`): a relative transport URL is joined to its `baseUrl`, and a
   * request with `UploadAuth.session` carries its headers (CSRF) and, with `credentials: "include"`, its cookies.
   */
  backend?: Backend
  /** One idempotency key for every try. 2 retries by default; `false` for none. */
  retry?: RetryOptions | false
  /** Default 3. */
  concurrency?: number
  /**
   * Keeps a `chunked` or `tus` session past a reload (`localResumeStore()`), by the file's name, size, date and
   * target: picked again, the same file continues where it stopped. Without it a session lasts as long as the queue.
   */
  resume?: UploadResumeStore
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
  /**
   * This upload's own words over the catalog's `dropFile`, `browseFiles` and `upload.*`: `drop` beside the picker,
   * `browse` its button (`msg("products.chooseImage")` for "Choose an image"), and a file's `remove`, `retry` and
   * `cancel` buttons, whose message gets `{ name }`, the file's name.
   */
  labels?: Readonly<Partial<Record<UploadLabel, Text>>>
  /** A stored image's text alternative, like the record's name or a caption it keeps; the file's name by default. */
  alt?: (file: UploadedFile) => Text
}

/** `message` is in the language of the labels it was checked with. */
export type UploadIssue = { code: UploadIssueCode; file: string; message: string }

export type UploadCheckOptions = {
  /** Counts toward `maxFiles`. */
  existing?: number
  /** Default the app's language. */
  locale?: Locale
  /** From `locale` by default. */
  labels?: UploadLabels
  /** @deprecated Sizes format in `locale`'s code. */
  code?: string
}

export type UploadCheck = { accepted: File[]; rejected: UploadIssue[] }

export type Upload<Ref> = {
  readonly options: UploadOptions<Ref>
  readonly accept: readonly string[]
  readonly multiple: boolean
  readonly concurrency: number
  /** The files it takes and why it refuses the others. The size is checked here only when there's no `transform`. */
  partition(files: readonly File[], options?: UploadCheckOptions): UploadCheck
  /** Why a prepared file is too large; `undefined` when it fits. */
  issueOf(file: Blob & { name?: string }, options?: UploadCheckOptions): UploadIssue | undefined
  /** @deprecated Use `partition`. */
  check(files: readonly File[], options?: UploadCheckOptions): UploadCheck
  /** @deprecated Use `issueOf`. */
  checkSize(file: Blob & { name?: string }, options?: UploadCheckOptions): UploadIssue | undefined
  /** @deprecated Pass `{ signal }`. */
  prepare(file: File, signal: AbortSignal): Promise<File>
  /** Runs `transform`, once. */
  prepare(file: File, options?: { signal?: AbortSignal | undefined }): Promise<File>
  /** Runs the transport once, without retry. */
  send(file: File, context: UploadSendContext): Promise<Ref>
  describe(ref: Ref): UploadedFile
  /**
   * This upload's own `labels` word, for the file `name`, in `locale` (the app's language by default); `undefined`
   * when it has none, so the catalog's shows.
   */
  labelOf(label: UploadLabel, context?: { name?: string; locale?: Locale }): string | undefined
  /** A stored file's text alternative from `alt`; `undefined` without one. */
  altOf(file: UploadedFile, context?: { locale?: Locale }): string | undefined
  /**
   * Deletes a stored file through the transport's `remove`: `false` when it has none. For a file no record kept;
   * `createUploadTracker` decides when.
   */
  remove(ref: Ref, context?: UploadRemoveContext): Promise<boolean>
  /** A queue for one field or record; `close()` it once nothing shows it. */
  open(context?: UploadQueueOptions<Ref>): UploadQueue<Ref>
  /** @deprecated Use `open`. */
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
  return options.labels ?? dataLabelsOf(localeOr(options.locale)).upload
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

function sendBy<Ref>(transport: UploadTransport<Ref>, file: File, context: UploadTransportContext): Promise<Ref> {
  if (transport.send) return transport.send(file, context)
  switch (transport.kind) {
    case UploadTransportKind.signedUrl:
      return sendSignedUrl(transport, file, context)
    case UploadTransportKind.signedPost:
      return sendSignedPost(transport, file, context)
    case UploadTransportKind.multipart:
      return sendMultipart(transport, file, context)
    case UploadTransportKind.raw:
      return sendRaw(transport, file, context)
    case UploadTransportKind.chunked:
      return sendChunked(transport, file, context)
    case UploadTransportKind.tus:
      return sendTus(transport, file, context)
    case UploadTransportKind.inline:
      return sendInline(transport, file, context)
    default:
      throw new TypeError(`Unknown upload transport, or one without send: ${JSON.stringify(transport)}`)
  }
}

const inlineMaxSize = <Ref>(transport: UploadTransport<Ref>) =>
  transport.kind === UploadTransportKind.inline ? (transport.maxSize ?? inlineDefaultMax) : undefined

function transportContext(context: UploadSendContext, backend: Backend | undefined): UploadTransportContext {
  const withBackend = context.backend === undefined && backend !== undefined ? { ...context, backend } : context
  return {
    ...withBackend,
    resume: context.resume ?? memoryResume(),
    request: (request) => uploadRequest(request, withBackend),
  }
}

function ownIssue(text: Text | undefined, locale: Locale | undefined, values: Readonly<Record<string, unknown>>) {
  if (text === undefined) return undefined
  if (!isMessageRef(text)) return resolveText(text, locale)
  return localeOr(locale).t(text.key, { ...values, ...text.values })
}

/** A record keeps the reference the transport resolves with, never the bytes. */
export function defineUpload<Ref>(options: UploadOptions<Ref>): Upload<Ref> {
  const accept = options.accept ?? []
  const maxFiles = options.maxFiles
  const maxSize = options.maxSize ?? inlineMaxSize(options.transport)
  const upload: Upload<Ref> = {
    options,
    accept,
    multiple: maxFiles !== 1,
    concurrency: Math.max(1, options.concurrency ?? 3),
    partition(files, checking = {}) {
      const labels = labelsOf(checking)
      const sizeCode = checking.code ?? localeOr(checking.locale).code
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
        else if (options.transform === undefined && maxSize !== undefined && file.size > maxSize) {
          const max = fileSizeText(maxSize, sizeCode)
          issue(UploadIssueCode.size, labels.issues.size(file.name, max), max)
        } else if (maxFiles !== undefined && held >= maxFiles)
          issue(UploadIssueCode.count, labels.issues.count(file.name, maxFiles, sizeCode), maxFiles)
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
    issueOf(file, checking = {}) {
      if (maxSize === undefined || file.size <= maxSize) return undefined
      const name = file.name ?? ""
      const max = fileSizeText(maxSize, checking.code ?? localeOr(checking.locale).code)
      const message =
        ownIssue(options.issues?.[UploadIssueCode.size], checking.locale, { file: name, max }) ??
        labelsOf(checking).issues.size(name, max)
      return { code: UploadIssueCode.size, file: name, message }
    },
    check: (files, checking) => upload.partition(files, checking),
    checkSize: (file, checking) => upload.issueOf(file, checking),
    async prepare(file: File, given?: AbortSignal | { signal?: AbortSignal | undefined }) {
      if (!options.transform) return file
      const signal = given instanceof AbortSignal ? given : (given?.signal ?? new AbortController().signal)
      return asFile(await options.transform(file, { signal }), file)
    },
    send: (file, context) => sendBy(options.transport, file, transportContext(context, options.backend)),
    async remove(ref, context = {}) {
      const transport = options.transport
      if (transport.remove === undefined) return false
      const call = { signal: context.signal ?? new AbortController().signal, session: context.session }
      const backend = options.backend
      await transport.remove(ref, {
        ...call,
        backend,
        request: (request) => uploadRequest(request, { ...call, backend }),
      })
      return true
    },
    describe: (ref) => (options.describe ? options.describe(ref) : uploadedFileOf(ref)),
    labelOf: (label, { name = "", locale } = {}) => ownIssue(options.labels?.[label], locale, { name }),
    altOf: (file, { locale } = {}) => (options.alt ? resolveText(options.alt(file), locale) : undefined),
    open: (context) => createUploadQueue(upload, context),
    queue: (queueOptions) => createUploadQueue(upload, queueOptions),
  }
  return upload
}
