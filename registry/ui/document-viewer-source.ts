import { isCompoundFile, readCompoundFile } from "@/lib/sheet-xls"
import { zipNames } from "@/lib/sheet-zip"

/** What a viewer can show: a URL, the file itself, or its bytes. */
type DocumentSource = string | URL | Blob | ArrayBuffer | Uint8Array<ArrayBuffer>

/** A format the viewer reads. */
export const DocumentFormat = {
  pdf: "pdf",
  docx: "docx",
  xlsx: "xlsx",
  xls: "xls",
  csv: "csv",
} as const
export type DocumentFormat = (typeof DocumentFormat)[keyof typeof DocumentFormat]

/** A format the viewer shows, or `unsupported` for anything else: legacy Word and PowerPoint files, archives… */
export const DocumentKind = { ...DocumentFormat, unsupported: "unsupported" } as const
export type DocumentKind = (typeof DocumentKind)[keyof typeof DocumentKind]

const documentFormats: readonly DocumentFormat[] = ["pdf", "docx", "xlsx", "xls", "csv"]

type DocumentFetch = (url: string, init: { signal?: AbortSignal }) => Promise<Response>

type LoadedDocument = {
  bytes: Uint8Array<ArrayBuffer>
  kind: DocumentKind
  name: string
  /** The media type to download it with. */
  type: string
}

/** A source that couldn't be read: the request failed or answered with an error status. */
class DocumentLoadError extends Error {
  override name = "DocumentLoadError"
  readonly status: number | undefined

  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

const mediaTypes: Readonly<Record<DocumentFormat, string>> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
}

const extensions: Readonly<Record<string, DocumentKind>> = {
  pdf: "pdf",
  docx: "docx",
  docm: "docx",
  xlsx: "xlsx",
  xlsm: "xlsx",
  xls: "xls",
  csv: "csv",
  tsv: "csv",
  doc: "unsupported",
  ppt: "unsupported",
  pptx: "unsupported",
}

function extensionOf(name: string) {
  const dot = name.lastIndexOf(".")
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase()
}

/** What the name and media type say the file is; `undefined` when neither says. */
function kindFromName(name: string, type = ""): DocumentKind | undefined {
  const byName = extensions[extensionOf(name)]
  if (byName) return byName
  const media = type.split(";")[0]!.trim().toLowerCase()
  const byType = documentFormats.find((format) => mediaTypes[format] === media)
  if (byType) return byType
  if (media === "text/tab-separated-values") return "csv"
  return undefined
}

const pdfMagic = "%PDF-"
const zipMagic = [0x50, 0x4b, 0x03, 0x04]

function startsWithPdf(bytes: Uint8Array) {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024))
  return head.includes(pdfMagic)
}

function looksLikeText(bytes: Uint8Array) {
  const sample = bytes.subarray(0, 4096)
  return !sample.includes(0)
}

// Spec: the bytes decide over the name, so a PDF saved as `.xlsx` still shows; the name decides between formats that
// share a container, and for text, which has no signature.
function sniffKind(bytes: Uint8Array, hint: DocumentKind | undefined): DocumentKind {
  if (startsWithPdf(bytes)) return "pdf"
  if (zipMagic.every((byte, index) => bytes[index] === byte)) {
    try {
      const names = zipNames(bytes)
      if (names.includes("word/document.xml")) return "docx"
      if (names.some((name) => name.startsWith("xl/"))) return "xlsx"
    } catch {
      return "unsupported"
    }
    return "unsupported"
  }
  if (isCompoundFile(bytes)) {
    try {
      const streams = readCompoundFile(bytes)
      return streams.has("Workbook") || streams.has("WORKBOOK") ? "xls" : "unsupported"
    } catch {
      return "unsupported"
    }
  }
  return hint === DocumentKind.csv && looksLikeText(bytes) ? "csv" : "unsupported"
}

function nameFromUrl(url: string) {
  try {
    const path = new URL(url, "http://localhost").pathname
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1))
  } catch {
    return ""
  }
}

// Spec: RFC 6266, the `filename*` (RFC 8187) form wins over `filename`.
function nameFromDisposition(header: string | null) {
  if (!header) return undefined
  const extended = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/iu.exec(header)
  if (extended) {
    try {
      return decodeURIComponent(extended[2]!.trim())
    } catch {
      return undefined
    }
  }
  return /filename\s*=\s*"?([^";]+)"?/iu.exec(header)?.[1]?.trim()
}

/** The name a source carries: a File's name, or a URL's last path segment. */
function sourceName(source: DocumentSource): string {
  if (typeof source === "string") return nameFromUrl(source)
  if (source instanceof URL) return nameFromUrl(source.href)
  if (typeof File !== "undefined" && source instanceof File) return source.name
  return ""
}

type LoadOptions = {
  name?: string
  type?: string
  format?: DocumentKind
  fetch?: DocumentFetch
  signal?: AbortSignal
}

const defaultFetch: DocumentFetch = (url, init) => fetch(url, init)

async function bytesOf(source: DocumentSource, options: LoadOptions) {
  if (typeof source === "string" || source instanceof URL) {
    const url = typeof source === "string" ? source : source.href
    let response: Response
    try {
      response = await (options.fetch ?? defaultFetch)(url, { signal: options.signal })
    } catch (error) {
      if (options.signal?.aborted) throw error
      throw new DocumentLoadError(error instanceof Error ? error.message : String(error))
    }
    if (!response.ok) throw new DocumentLoadError(`the server answered ${String(response.status)}`, response.status)
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      name: nameFromDisposition(response.headers.get("content-disposition")),
      type: response.headers.get("content-type") ?? undefined,
    }
  }
  // Workaround: a Blob or buffer from another realm (an iframe, a test environment) fails `instanceof`, so the checks
  // go by shape.
  if (ArrayBuffer.isView(source)) return { bytes: source }
  if ("arrayBuffer" in source) return { bytes: new Uint8Array(await source.arrayBuffer()), type: source.type }
  return { bytes: new Uint8Array(source) }
}

/** Reads a source and tells its format from its bytes, its name and its media type. */
async function loadDocument(source: DocumentSource, options: LoadOptions): Promise<LoadedDocument> {
  const read = await bytesOf(source, options)
  const name = options.name ?? read.name ?? sourceName(source)
  const type = options.type ?? read.type ?? ""
  const kind = options.format ?? sniffKind(read.bytes, kindFromName(name, type))
  const mediaType = kind === DocumentKind.unsupported ? type || "application/octet-stream" : mediaTypes[kind]
  return { bytes: read.bytes, kind, name, type: mediaType }
}

export { DocumentLoadError, documentFormats, kindFromName, loadDocument, nameFromDisposition, sniffKind, sourceName }
export type { DocumentFetch, DocumentSource, LoadedDocument }
