import { createVirtualizer } from "@ui-sdk/core"
import { GlobalWorkerOptions, getDocument, TextLayer } from "pdfjs-dist"
import type { PDFDocumentProxy, PDFPageProxy, TextContent, TextItem } from "pdfjs-dist/types/src/display/api"
import { useEffect, useEffectEvent, useLayoutEffect, useState, useSyncExternalStore } from "react"

import type { DocumentViewerApi, DocumentViewerPdfOptions } from "@/components/ui/document-viewer-renderer"
import type { LoadedDocument } from "@/components/ui/document-viewer-source"
import { layersBesideViewport } from "@/components/ui/scroll-area-layers"
import { useWidth } from "@/components/ui/use-document-viewer-source"

const PAGE_GAP = 16
const PAGE_PADDING = 16
// Perf: a canvas past about 16 million pixels costs more memory than the eye gains, and Safari refuses larger ones.
const MAX_CANVAS_PIXELS = 16_777_216

type PageSize = { width: number; height: number }

type PdfMatch = { page: number; start: number; end: number }

type PdfFile = {
  document: PDFDocumentProxy
  first: PageSize
  sizes: Map<number, PageSize>
  pages: Map<number, Promise<PDFPageProxy>>
  texts: Map<number, Promise<PageText>>
}

/** A page's text as one string, with where each pdf.js text item starts in it. */
type PageText = { text: string; starts: number[]; lengths: number[] }

let workerReady = false

// Spec: the worker is created where pdf.js is imported, so a bundler (Vite, webpack 5, Turbopack) emits it as a
// chunk of its own from the package; an app that serves it elsewhere passes `pdf.worker`.
function configureWorker(worker: DocumentViewerPdfOptions["worker"]) {
  if (workerReady && worker === undefined) return
  if (typeof worker === "string") GlobalWorkerOptions.workerSrc = worker
  else if (typeof worker === "function") GlobalWorkerOptions.workerPort = worker()
  else if (worker) GlobalWorkerOptions.workerPort = worker
  else if (!GlobalWorkerOptions.workerPort && !GlobalWorkerOptions.workerSrc)
    GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), {
      type: "module",
    })
  workerReady = true
}

const files = new WeakMap<LoadedDocument, Promise<PdfFile | Error>>()

function pdfFileOf(loaded: LoadedDocument, options: DocumentViewerPdfOptions | undefined) {
  let file = files.get(loaded)
  if (file) return file
  file = openPdf(loaded, options).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))))
  files.set(loaded, file)
  return file
}

async function openPdf(loaded: LoadedDocument, options: DocumentViewerPdfOptions | undefined): Promise<PdfFile> {
  configureWorker(options?.worker)
  const task = getDocument({
    // Workaround: pdf.js moves the buffer it's given to its worker, so it gets a copy and the download keeps the original.
    data: loaded.bytes.slice(),
    isEvalSupported: false,
    enableXfa: false,
    cMapUrl: options?.cMapUrl,
    cMapPacked: true,
    standardFontDataUrl: options?.standardFontDataUrl,
    wasmUrl: options?.wasmUrl,
  })
  const document = await task.promise
  const page = await document.getPage(1)
  const { width, height } = page.getViewport({ scale: 1 })
  const first = { width, height }
  return {
    document,
    first,
    sizes: new Map([[1, first]]),
    pages: new Map([[1, Promise.resolve(page)]]),
    texts: new Map(),
  }
}

function pageOf(file: PdfFile, number: number) {
  let page = file.pages.get(number)
  if (!page) {
    page = file.document.getPage(number)
    file.pages.set(number, page)
  }
  return page
}

const isTextItem = (item: TextContent["items"][number]): item is TextItem => "str" in item

function textOf(file: PdfFile, number: number) {
  let text = file.texts.get(number)
  if (!text) {
    text = pageOf(file, number)
      .then((page) => page.getTextContent())
      .then((content) => {
        const starts: number[] = []
        const lengths: number[] = []
        let joined = ""
        for (const item of content.items.filter(isTextItem)) {
          starts.push(joined.length)
          lengths.push(item.str.length)
          joined += item.str
          if (item.hasEOL) joined += " "
        }
        return { text: joined, starts, lengths }
      })
    file.texts.set(number, text)
  }
  return text
}

const holds = new Map<PdfFile, { users: number; release?: ReturnType<typeof setTimeout> }>()

function hold(loaded: LoadedDocument, file: PdfFile) {
  const held = holds.get(file) ?? { users: 0 }
  holds.set(file, held)
  held.users += 1
  clearTimeout(held.release)
  return () => {
    held.users -= 1
    if (held.users > 0) return
    held.release = setTimeout(() => {
      if (held.users > 0) return
      holds.delete(file)
      files.delete(loaded)
      void file.document.destroy()
    }, 1000)
  }
}

/** Keeps the file open while a viewer shows it; the last one to leave destroys it, after a remount had its chance. */
function usePdfFile(loaded: LoadedDocument, file: PdfFile) {
  useEffect(() => hold(loaded, file), [loaded, file])
}

function createPages(file: PdfFile, initialScale: number) {
  let scale = initialScale
  const virtualizer = createVirtualizer({
    count: () => file.document.numPages,
    estimate: (index) => (file.sizes.get(index + 1) ?? file.first).height * scale + PAGE_GAP,
    key: (index) => String(index + 1),
    overscan: 1,
  })
  return {
    virtualizer,
    // Workaround: UI SDK's virtualizer types its closures as methods; these pass them on as functions.
    subscribe: (listener: () => void) => virtualizer.subscribe(listener),
    items: () => virtualizer.items(),
    setScale: (next: number) => {
      scale = next
      virtualizer.reset()
      virtualizer.refresh()
    },
    // Perf: pdf.js gives every page's size, so pages are placed from it and never measured in the DOM.
    resized: () => {
      virtualizer.reset()
      virtualizer.refresh()
    },
  }
}

/**
 * The pages' virtualizer: only the pages near the view render, each sized from its own viewport once pdf.js read it
 * and from the first page's until then. Reports the page in view on scroll, and the scale `fit-width` comes to.
 */
function usePdfPages(file: PdfFile, api: DocumentViewerApi, zoom: number | "fit-width") {
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const width = useWidth(scroller)
  const fit = width > 0 ? Math.max(0.25, (width - PAGE_PADDING * 2) / file.first.width) : 1
  const scale = zoom === "fit-width" ? Math.round(fit * 1000) / 1000 : zoom
  const [pages] = useState(() => createPages(file, scale))
  const virtual = pages.virtualizer
  useLayoutEffect(() => {
    pages.setScale(scale)
  }, [pages, scale])
  const items = useSyncExternalStore(pages.subscribe, pages.items, pages.items)
  const reportPage = useEffectEvent((element: HTMLElement) => {
    const probe = element.scrollTop + element.clientHeight * 0.3
    const shown = virtual.items()
    let page = shown[0] ? shown[0].index + 1 : 1
    for (const item of shown) if (item.start <= probe) page = item.index + 1
    api.pageInView(page)
  })
  useEffect(() => {
    if (!scroller) return
    const restore = layersBesideViewport(scroller)
    const disconnect = virtual.connect(scroller)
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        reportPage(scroller)
      })
    }
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", onScroll)
      disconnect()
      restore()
    }
  }, [scroller, virtual])
  useEffect(() => {
    api.report({ pageCount: file.document.numPages, sheets: [] })
  }, [api, file])
  useEffect(() => {
    api.report({ scale })
  }, [api, scale])
  const widest = Math.max(file.first.width, ...[...file.sizes.values()].map((size) => size.width))
  return {
    items,
    scale,
    connect: setScroller,
    totalHeight: virtual.size(),
    totalWidth: widest * scale + PAGE_PADDING * 2,
    resized: pages.resized,
    scrollToPage: (page: number) => {
      virtual.scrollToIndex(page - 1, { align: "start" })
    },
    scroller,
  }
}

function abortable() {
  const controller = new AbortController()
  return {
    aborted: () => controller.signal.aborted,
    abort: () => {
      controller.abort()
    },
  }
}

type CanvasPage = {
  file: PdfFile
  number: number
  scale: number
  canvas: HTMLCanvasElement | null
  textLayer: HTMLElement | null
  onSize: (size: PageSize) => void
  onText: (layer: TextLayer | undefined) => void
}

/** Draws one page on its canvas and lays its text over it, again when the scale changes; leaving cancels both. */
function usePdfCanvas({ file, number, scale, canvas, textLayer, onSize, onText }: CanvasPage) {
  const sized = useEffectEvent(onSize)
  const texted = useEffectEvent(onText)
  useEffect(() => {
    if (!canvas || !textLayer) return
    const { aborted, abort } = abortable()
    let cancelRender: (() => void) | undefined
    let layer: TextLayer | undefined
    void pageOf(file, number)
      .then(async (page) => {
        if (aborted()) return
        const natural = page.getViewport({ scale: 1 })
        const size = { width: natural.width, height: natural.height }
        const known = file.sizes.get(number)
        if (!known || known.width !== size.width || known.height !== size.height) {
          file.sizes.set(number, size)
          sized(size)
        }
        const viewport = page.getViewport({ scale })
        const ratio = Math.min(
          globalThis.devicePixelRatio || 1,
          Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, viewport.width * viewport.height)),
        )
        canvas.width = Math.floor(viewport.width * ratio)
        canvas.height = Math.floor(viewport.height * ratio)
        const task = page.render({
          canvas,
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        })
        // Spec: cancelling a render rejects its promise with pdf.js's RenderingCancelledException, so it's handled
        // from the start: leaving while the text loads cancels the render before anything else awaits it.
        const drawn = task.promise.catch(() => {})
        cancelRender = () => {
          task.cancel()
        }
        const content = await page.getTextContent()
        if (aborted()) return
        // Perf: pdf.js measures every text run on a canvas in the document; laid out in the page, each measure would
        // first restyle the page for the run before it. Laid out apart, the runs join the page in one append.
        const detached = textLayer.ownerDocument.createElement("div")
        layer = new TextLayer({ textContentSource: content, container: detached, viewport })
        await layer.render()
        if (aborted()) return
        textLayer.replaceChildren(...detached.childNodes)
        texted(layer)
        await drawn
      })
      .catch((error: unknown) => {
        // Spec: leaving cancels the text layer too, which rejects its render with pdf.js's AbortException.
        if (!aborted()) throw error
      })
    return () => {
      abort()
      cancelRender?.()
      layer?.cancel()
      texted(undefined)
    }
  }, [file, number, scale, canvas, textLayer])
}

/** Every match of `query` in the document, page by page, case-insensitively; reads each page's text once. */
function usePdfSearch(file: PdfFile, query: string, api: DocumentViewerApi) {
  const [found, setFound] = useState<{ query: string; matches: PdfMatch[] }>({ query: "", matches: [] })
  const report = useEffectEvent((count: number) => {
    api.reportMatches(count)
  })
  const needle = query.trim().toLocaleLowerCase()
  useEffect(() => {
    if (needle === "") {
      report(0)
      return
    }
    const { aborted, abort } = abortable()
    const numbers = Array.from({ length: file.document.numPages }, (_, index) => index + 1)
    void Promise.all(numbers.map((number) => textOf(file, number))).then((texts) => {
      if (aborted()) return
      const matches: PdfMatch[] = []
      texts.forEach((page, index) => {
        const haystack = page.text.toLocaleLowerCase()
        if (haystack.length !== page.text.length) return
        for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length))
          matches.push({ page: index + 1, start: at, end: at + needle.length })
      })
      setFound({ query, matches })
      report(matches.length)
    })
    return abort
  }, [file, query, needle])
  return needle !== "" && found.query === query ? found.matches : []
}

export { PAGE_GAP, PAGE_PADDING, pdfFileOf, textOf, usePdfCanvas, usePdfFile, usePdfPages, usePdfSearch }
export type { PageText, PdfFile, PdfMatch }
