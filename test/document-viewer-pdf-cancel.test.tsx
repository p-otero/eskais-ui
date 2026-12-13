import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { type PdfFile, usePdfCanvas } from "@/components/ui/use-document-viewer-pdf"

const textLayer = vi.hoisted(() => ({ render: vi.fn(() => Promise.resolve()), cancel: vi.fn() }))

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: vi.fn(),
  TextLayer: vi.fn(function TextLayer() {
    return textLayer
  }),
}))

// pdf.js's exceptions aren't Errors: a console reads one as its (minified) class name.
class RenderingCancelledException {
  name = "RenderingCancelledException"
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

function pdfPage() {
  const text = deferred<{ items: never[] }>()
  const drawing = deferred<undefined>()
  const page = {
    getViewport: () => ({ width: 100, height: 200 }),
    getTextContent: () => text.promise,
    render: () => ({
      promise: drawing.promise,
      cancel: () => {
        drawing.reject(new RenderingCancelledException())
      },
    }),
  }
  const file = {
    document: { numPages: 1 },
    first: { width: 100, height: 200 },
    sizes: new Map([[1, { width: 100, height: 200 }]]),
    pages: new Map([[1, Promise.resolve(page)]]),
    texts: new Map(),
  } as unknown as PdfFile
  return { file, text }
}

const unhandled = vi.fn()

beforeEach(() => {
  process.on("unhandledRejection", unhandled)
})

afterEach(() => {
  process.off("unhandledRejection", unhandled)
  unhandled.mockClear()
})

function mountCanvas(file: PdfFile) {
  return renderHook(() => {
    usePdfCanvas({
      file,
      number: 1,
      scale: 1,
      canvas: document.createElement("canvas"),
      textLayer: document.createElement("div"),
      onSize: () => {},
      onText: () => {},
    })
  })
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test("a page that leaves while its text loads cancels its render without an unhandled rejection", async () => {
  const { file, text } = pdfPage()
  const { unmount } = mountCanvas(file)
  await settle()
  unmount()
  text.resolve({ items: [] })
  await settle()
  expect(unhandled).not.toHaveBeenCalled()
})

test("a page that leaves while its text layer renders rejects nothing unhandled", async () => {
  const { file, text } = pdfPage()
  const layered = deferred<undefined>()
  textLayer.render.mockReturnValueOnce(layered.promise)
  textLayer.cancel.mockImplementationOnce(() => {
    layered.reject(new RenderingCancelledException())
  })
  const { unmount } = mountCanvas(file)
  text.resolve({ items: [] })
  await settle()
  unmount()
  await settle()
  expect(textLayer.cancel).toHaveBeenCalled()
  expect(unhandled).not.toHaveBeenCalled()
})
