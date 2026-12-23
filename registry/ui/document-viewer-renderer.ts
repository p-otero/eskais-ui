import type { PrimitiveHandle } from "@ui-sdk/react/primitive"
import type { ComponentType } from "react"

import type { DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import type { documentViewer, DocumentViewerState } from "@/components/ui/document-viewer-primitive"
import { DocumentFormat, type LoadedDocument } from "@/components/ui/document-viewer-source"

type DocumentViewerApi = PrimitiveHandle<typeof documentViewer>["api"]

/** Where pdf.js finds its worker and its optional assets; see the item's docs for Vite and Next.js. */
type DocumentViewerPdfOptions = {
  /** A worker of your own (`new Worker(url, { type: "module" })`), or the URL of `pdf.worker.min.mjs`. */
  worker?: Worker | string | (() => Worker)
  /** The `cmaps/` folder of pdfjs-dist, served as is, for PDFs with non-embedded CJK fonts. */
  cMapUrl?: string
  /** The `standard_fonts/` folder of pdfjs-dist, for PDFs that use the 14 standard fonts without embedding them. */
  standardFontDataUrl?: string
  /** The `wasm/` folder of pdfjs-dist, for JPEG 2000 and JBIG2 images. */
  wasmUrl?: string
}

type DocumentRendererProps = {
  api: DocumentViewerApi
  state: DocumentViewerState
  document: LoadedDocument
  labels: DocumentViewerLabels
  pdf: DocumentViewerPdfOptions | undefined
}

const RendererKind = { pdf: DocumentFormat.pdf, docx: DocumentFormat.docx, sheet: "sheet" } as const
type RendererKind = (typeof RendererKind)[keyof typeof RendererKind]

type RendererModule = { Renderer: ComponentType<DocumentRendererProps> } | { failed: Error }

const loaders: Readonly<Record<RendererKind, () => Promise<{ Renderer: ComponentType<DocumentRendererProps> }>>> = {
  pdf: () => import("@/components/ui/document-viewer-pdf").then((module) => ({ Renderer: module.DocumentViewerPdf })),
  docx: () =>
    import("@/components/ui/document-viewer-docx").then((module) => ({ Renderer: module.DocumentViewerDocx })),
  sheet: () =>
    import("@/components/ui/document-viewer-sheet").then((module) => ({ Renderer: module.DocumentViewerSheet })),
}

const rendererOf = (format: DocumentFormat) =>
  format === DocumentFormat.pdf || format === DocumentFormat.docx ? format : RendererKind.sheet

const modules = new Map<string, Promise<RendererModule>>()

/**
 * The renderer chunk for a format, imported once and kept: a page that shows only CSV never downloads pdf.js. A failed
 * import resolves to the error until `forgetRenderer` lets the next call try again.
 */
function loadRenderer(format: DocumentFormat): Promise<RendererModule> {
  const key = rendererOf(format)
  const cached = modules.get(key)
  if (cached) return cached
  const promise = loaders[key]().catch((error: unknown) => ({
    failed: error instanceof Error ? error : new Error(String(error)),
  }))
  modules.set(key, promise)
  return promise
}

function forgetRenderer(format: DocumentFormat) {
  modules.delete(rendererOf(format))
}

/** Starts downloading a format's renderer before a viewer needs it, like on a link's hover. */
function preloadDocumentViewer(format: DocumentFormat) {
  void loadRenderer(format)
}

export { forgetRenderer, loadRenderer, preloadDocumentViewer }
export type { DocumentRendererProps, DocumentViewerApi, DocumentViewerPdfOptions, RendererModule }
