import { ErrorReason } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { appError } from "../errors/adapters.ts"
import { format } from "../i18n/fmt.ts"
import { localeOr } from "../i18n/current-locale.ts"
import { uploadLabelsOf } from "../i18n/upload-messages.ts"
import {
  InlineEncoding,
  UploadTransportKind,
  type InlineFile,
  type InlineTransport,
  type UploadTransportContext,
} from "./transport.ts"
import type { Sending, TransportOptions } from "./transports.ts"

export const inlineDefaultMax = 1_000_000

function readDataUrl(file: File, context: UploadTransportContext) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    const abort = () => reader.abort()
    reader.addEventListener("progress", (event) => context.onProgress(event.loaded, file.size))
    reader.addEventListener("load", () => {
      context.signal.removeEventListener("abort", abort)
      resolve(String(reader.result))
    })
    reader.addEventListener("error", () => {
      context.signal.removeEventListener("abort", abort)
      reject(reader.error ?? new DOMException("The file couldn't be read.", "NotReadableError"))
    })
    reader.addEventListener("abort", () => {
      context.signal.removeEventListener("abort", abort)
      reject(new DOMException("Aborted", "AbortError"))
    })
    if (context.signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"))
      return
    }
    context.signal.addEventListener("abort", abort, { once: true })
    reader.readAsDataURL(file)
  })
}

export async function sendInline<Ref>(
  transport: TransportOptions<InlineTransport<Ref>>,
  file: File,
  context: UploadTransportContext,
): Promise<Ref> {
  const max = transport.maxSize ?? inlineDefaultMax
  if (file.size > max) {
    const locale = localeOr(undefined)
    const message = uploadLabelsOf(locale).issues.size(file.name, format(locale.code).fileSize(max))
    throw new ServiceFailure(appError(ErrorReason.validation, message))
  }
  const url = await readDataUrl(file, context)
  const value: string | InlineFile =
    transport.encoding === InlineEncoding.dataUrl
      ? url
      : { name: file.name, type: file.type, size: file.size, data: url.slice(url.indexOf(",") + 1) }
  return transport.read(value, file)
}

type InlineOptions<Ref> = Omit<TransportOptions<InlineTransport<Ref>>, "read">

/**
 * The file read into the record, for a legacy API that takes it in the JSON body: a `data:` URL, or
 * `{ name, type, size, data }` in base64. Refuses a file over `maxSize` (1 MB by default).
 */
export function inlineTransport(
  options: InlineOptions<string> & { encoding: typeof InlineEncoding.dataUrl },
): InlineTransport<string> & Sending<string>
export function inlineTransport(
  options: InlineOptions<InlineFile> & { encoding: typeof InlineEncoding.base64 },
): InlineTransport<InlineFile> & Sending<InlineFile>
export function inlineTransport(
  options: InlineOptions<string | InlineFile>,
): InlineTransport<string | InlineFile> & Sending<string | InlineFile> {
  const transport: TransportOptions<InlineTransport<string | InlineFile>> = { ...options, read: (value) => value }
  return {
    ...transport,
    kind: UploadTransportKind.inline,
    send: (file, context) => sendInline(transport, file, context),
  }
}
