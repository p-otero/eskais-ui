"use client"

import { useState } from "react"

import type { DocumentRendererProps } from "@/components/ui/document-viewer-renderer"
import { DocumentFailed, DocumentSkeleton } from "@/components/ui/document-viewer-states"
import { ScrollArea, ScrollAreaCorner, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { useDocxPages, useDocxRender, useDocxSearch } from "@/components/ui/use-document-viewer-docx"

function DocumentViewerDocx({ api, state, document, labels }: DocumentRendererProps) {
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const rendered = useDocxRender(document, host)
  const view = rendered && "view" in rendered ? rendered.view : undefined
  const pages = useDocxPages(view, scroller, api, state.zoom)
  useDocxSearch(
    view,
    scroller,
    api,
    state.query,
    state.match,
    { count: state.jump, to: state.jumpTo, page: state.page },
    pages.scrollToPage,
  )
  if (rendered && "error" in rendered) return <DocumentFailed labels={labels} />
  return (
    <ScrollArea className="relative flex min-h-0 flex-1 flex-col bg-muted">
      <ScrollAreaViewport
        ref={setScroller}
        className="min-h-0 flex-1 overscroll-contain"
        render={(viewport) => <div {...viewport} data-slot="document-viewer-pages-viewport" />}
      >
        <div
          ref={setHost}
          role="document"
          aria-label={document.name || labels.document}
          aria-busy={view ? undefined : true}
          data-slot="document-viewer-docx"
          className="min-w-fit"
        />
      </ScrollAreaViewport>
      {view ? null : (
        <div className="absolute inset-0 flex">
          <DocumentSkeleton labels={labels} />
        </div>
      )}
      <ScrollAreaScrollbar data-agent-hidden="" />
      <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      <ScrollAreaCorner />
    </ScrollArea>
  )
}

export { DocumentViewerDocx }
