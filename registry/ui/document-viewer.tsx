"use client"

import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { Suspense, use, useMemo, useState, type ComponentProps, type ReactNode } from "react"

import { documentViewerLabels, type DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import {
  documentViewer,
  type DocumentViewerOptions,
  type DocumentViewerState,
  DocumentViewerStatus,
  type DocumentZoom,
} from "@/components/ui/document-viewer-primitive"
import {
  forgetRenderer,
  loadRenderer,
  preloadDocumentViewer,
  type DocumentRendererProps,
  type DocumentViewerApi,
  type DocumentViewerPdfOptions,
} from "@/components/ui/document-viewer-renderer"
import {
  DocumentKind,
  type DocumentFetch,
  type DocumentFormat,
  type DocumentSource,
  type LoadedDocument,
} from "@/components/ui/document-viewer-source"
import { DocumentFailed, DocumentSkeleton, DocumentUnsupported } from "@/components/ui/document-viewer-states"
import { DocumentViewerToolbar } from "@/components/ui/document-viewer-toolbar"
import { useCanFullscreen, useDocumentSource, useFullscreen } from "@/components/ui/use-document-viewer-source"
import { cn } from "@/lib/utils"

type DocumentViewerProps = Omit<ComponentProps<"div">, "children" | "onError" | "onLoad"> &
  Omit<DocumentViewerOptions, "status" | "kind" | "downloadable" | "save" | "fileName"> & {
    /** A URL (fetched with `fetch`), a Blob or File, or the file's bytes. */
    source: DocumentSource
    /** The file name shown and downloaded; by default a File's name, the response's, or the URL's last segment. */
    name?: string
    /** The media type, when neither the name nor the bytes tell the format. */
    type?: string
    /** Shows the source as this format, whatever its name and bytes say. */
    format?: DocumentKind
    /** Fetches a URL source, for an authenticated request: `(url, { signal }) => fetch(url, { signal, headers })`. */
    fetch?: DocumentFetch
    /** pdf.js's worker and assets. */
    pdf?: DocumentViewerPdfOptions
    /** Offers the download button and the `download` action. @defaultValue true */
    download?: boolean
    /** Offers the full screen button where the page may use it. @defaultValue true */
    fullscreen?: boolean
    /** Shows the toolbar. Agents keep every action without it. @defaultValue true */
    toolbar?: boolean
    /** Content at the end of the toolbar, like a Close or Share button. */
    actions?: ReactNode
    /** Names the viewer, for screen readers and agents. */
    label?: string
    labels?: Partial<DocumentViewerLabels>
    onLoad?: (document: LoadedDocument) => void
    onError?: (error: Error) => void
  }

const objectKeys = new WeakMap<object, string>()
let objectCount = 0

// Spec: a new source starts over (page 1, the first sheet, its own zoom), so the frame is keyed by the source: a URL
// by its text, a Blob or bytes by identity.
function sourceKey(source: DocumentSource) {
  if (typeof source === "string") return source
  if (source instanceof URL) return source.href
  let key = objectKeys.get(source)
  if (key === undefined) {
    objectCount += 1
    key = `object-${String(objectCount)}`
    objectKeys.set(source, key)
  }
  return key
}

function saveFile(document: LoadedDocument) {
  const url = URL.createObjectURL(new Blob([document.bytes], { type: document.type }))
  const link = window.document.createElement("a")
  link.href = url
  link.download = document.name || "document"
  link.rel = "noopener"
  link.click()
  // Workaround: Safari and Firefox read the object URL after `click()` returns, so it's revoked later.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 60_000)
}

function RendererFor({
  format,
  onRetry,
  ...props
}: DocumentRendererProps & { format: DocumentFormat; onRetry: () => void }) {
  const module = use(loadRenderer(format))
  if ("failed" in module) return <DocumentFailed labels={props.labels} onRetry={onRetry} />
  const { Renderer } = module
  return <Renderer {...props} />
}

type BodyProps = {
  api: DocumentViewerApi
  state: DocumentViewerState
  loaded: ReturnType<typeof useDocumentSource>
  labels: DocumentViewerLabels
  pdf: DocumentViewerPdfOptions | undefined
  download: boolean
  onRetry: () => void
}

function DocumentBody({ api, state, loaded, labels, pdf, download, onRetry }: BodyProps) {
  if (loaded.status === DocumentViewerStatus.loading) return <DocumentSkeleton labels={labels} />
  if (loaded.status === DocumentViewerStatus.error) return <DocumentFailed labels={labels} onRetry={onRetry} />
  const { document } = loaded
  if (document.kind === DocumentKind.unsupported)
    return (
      <DocumentUnsupported
        labels={labels}
        name={document.name}
        onDownload={download ? (event) => api.download({ reason: "item-press", event }) : undefined}
      />
    )
  const format = document.kind
  return (
    <Suspense fallback={<DocumentSkeleton labels={labels} />}>
      <RendererFor
        key={state.kind}
        format={format}
        api={api}
        state={state}
        document={document}
        labels={labels}
        pdf={pdf}
        onRetry={() => {
          forgetRenderer(format)
          onRetry()
        }}
      />
    </Suspense>
  )
}

/**
 * Shows a PDF, a Word document (`.docx`), a spreadsheet (`.xlsx`, `.xls`) or a CSV file with one toolbar: pages, zoom,
 * find, download and full screen. Each format's renderer is a separate chunk loaded when a document of that format
 * opens. Anything else, legacy `.doc` and `.ppt` included, shows an unsupported state with its download.
 */
function DocumentViewer(props: DocumentViewerProps) {
  const [reloads, setReloads] = useState(0)
  return (
    <DocumentViewerFrame
      key={sourceKey(props.source)}
      {...props}
      reloads={reloads}
      onReload={() => {
        setReloads((count) => count + 1)
      }}
    />
  )
}

function DocumentViewerFrame({
  source,
  name: nameProp,
  type,
  format,
  fetch,
  pdf,
  download = true,
  fullscreen = true,
  toolbar = true,
  actions,
  label,
  labels: labelsProp,
  onLoad,
  onError,
  page,
  defaultPage,
  onPageChange,
  zoom,
  defaultZoom,
  onZoomChange,
  sheet,
  defaultSheet,
  onSheetChange,
  query,
  defaultQuery,
  onQueryChange,
  onDownload,
  className,
  reloads,
  onReload,
  ...props
}: DocumentViewerProps & { reloads: number; onReload: () => void }) {
  const labels = useMemo(() => ({ ...documentViewerLabels, ...labelsProp }), [labelsProp])
  const loaded = useDocumentSource(source, reloads, { name: nameProp, type, format, fetch, onLoad, onError })
  const document = loaded.status === DocumentViewerStatus.ready ? loaded.document : undefined
  const handle = usePrimitive(documentViewer, {
    status: loaded.status,
    kind: document?.kind,
    downloadable: download,
    save: document
      ? () => {
          saveFile(document)
        }
      : undefined,
    fileName: document?.name,
    page,
    defaultPage,
    onPageChange,
    zoom,
    defaultZoom,
    onZoomChange,
    sheet,
    defaultSheet,
    onSheetChange,
    query,
    defaultQuery,
    onQueryChange,
    onDownload,
  })
  const { api } = handle
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const canFullscreen = useCanFullscreen()
  const isFullscreen = useFullscreen(root)
  const name = document?.name ?? nameProp ?? ""

  return usePart(
    handle,
    "root",
    {},
    {
      ...({ "data-slot": "document-viewer" } as Record<`data-${string}`, string>),
      ref: setRoot,
      "aria-label": label ?? (name || labels.viewer),
      "aria-busy": loaded.status === DocumentViewerStatus.loading ? true : undefined,
      className: cn(
        "relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-surface border bg-background text-foreground [&:fullscreen]:rounded-none [&:fullscreen]:border-0",
        className,
      ),
      ...props,
      children: (state: DocumentViewerState) => (
        <>
          {toolbar && (
            <DocumentViewerToolbar
              api={api}
              state={state}
              labels={labels}
              name={name}
              downloadable={download}
              actions={actions}
              fullscreen={
                fullscreen
                  ? {
                      available: canFullscreen,
                      active: isFullscreen,
                      toggle: () => {
                        if (!root) return
                        if (isFullscreen) void root.ownerDocument.exitFullscreen()
                        else void root.requestFullscreen().catch(() => {})
                      },
                    }
                  : undefined
              }
            />
          )}
          <DocumentBody
            api={api}
            state={state}
            loaded={loaded}
            labels={labels}
            pdf={pdf}
            download={download}
            onRetry={onReload}
          />
        </>
      ),
    },
    "div",
  )
}

export { DocumentViewer, preloadDocumentViewer }
export type {
  DocumentFetch,
  DocumentFormat,
  DocumentKind,
  DocumentSource,
  DocumentViewerLabels,
  DocumentViewerPdfOptions,
  DocumentViewerProps,
  DocumentViewerState,
  DocumentZoom,
  LoadedDocument,
}
