import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"

import {
  loadDocument,
  type DocumentFetch,
  type DocumentKind,
  type DocumentSource,
  type LoadedDocument,
} from "@/components/ui/document-viewer-source"
import { DocumentViewerStatus } from "@/components/ui/document-viewer-primitive"

type SourceState =
  | { status: typeof DocumentViewerStatus.loading }
  | { status: typeof DocumentViewerStatus.ready; document: LoadedDocument }
  | { status: typeof DocumentViewerStatus.error; error: Error }

type SourceOptions = {
  name?: string
  type?: string
  format?: DocumentKind
  fetch?: DocumentFetch
  onLoad?: (document: LoadedDocument) => void
  onError?: (error: Error) => void
}

const loading: SourceState = { status: "loading" }

/** Reads `source` once per source and per `attempt`, aborting a read that a newer one replaced. */
function useDocumentSource(source: DocumentSource, attempt: number, options: SourceOptions) {
  const [state, setState] = useState<{ source: DocumentSource; attempt: number; value: SourceState }>({
    source,
    attempt,
    value: loading,
  })
  const read = useEffectEvent((signal: AbortSignal) =>
    loadDocument(source, {
      name: options.name,
      type: options.type,
      format: options.format,
      fetch: options.fetch,
      signal,
    }),
  )
  const loaded = useEffectEvent((document: LoadedDocument) => options.onLoad?.(document))
  const failed = useEffectEvent((error: Error) => options.onError?.(error))
  useEffect(() => {
    const controller = new AbortController()
    read(controller.signal).then(
      (document) => {
        if (controller.signal.aborted) return
        setState({ source, attempt, value: { status: "ready", document } })
        loaded(document)
      },
      (reason: unknown) => {
        if (controller.signal.aborted) return
        const error = reason instanceof Error ? reason : new Error(String(reason))
        setState({ source, attempt, value: { status: "error", error } })
        failed(error)
      },
    )
    return () => {
      controller.abort()
    }
  }, [source, attempt])
  return state.source === source && state.attempt === attempt ? state.value : loading
}

const fullscreenElement = (element: HTMLElement | null) => () =>
  element !== null && element.ownerDocument.fullscreenElement === element

function subscribeFullscreen(element: HTMLElement | null) {
  return (notify: () => void) => {
    if (!element) return () => {}
    element.ownerDocument.addEventListener("fullscreenchange", notify)
    return () => {
      element.ownerDocument.removeEventListener("fullscreenchange", notify)
    }
  }
}

/** Whether `element` fills the screen now, through the Fullscreen API. */
function useFullscreen(element: HTMLElement | null) {
  const subscribe = useMemo(() => subscribeFullscreen(element), [element])
  const read = useMemo(() => fullscreenElement(element), [element])
  return useSyncExternalStore(subscribe, read, () => false)
}

const canFullscreen = () => typeof document !== "undefined" && document.fullscreenEnabled

/** Whether the page may enter full screen: `false` on the server and in a frame without permission. */
function useCanFullscreen() {
  return useSyncExternalStore(noSubscription, canFullscreen, () => false)
}

const noSubscription = () => () => {}

/** The inner width of the element the pages scroll in, which `fit-width` fits them to. */
function useWidth(element: HTMLElement | null) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    if (!element) return
    const measure = () => {
      setWidth(element.clientWidth)
    }
    measure()
    if (typeof ResizeObserver !== "function") return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [element])
  return width
}

export { useCanFullscreen, useDocumentSource, useFullscreen, useWidth }
export type { SourceState }
