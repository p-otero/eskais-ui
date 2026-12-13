"use client"

import type { TextLayer } from "pdfjs-dist"
import { memo, use, useState } from "react"

import type { DocumentViewerLabels } from "@/components/ui/document-viewer-labels"
import { highlightCss } from "@/components/ui/document-viewer-highlights"
import type { DocumentRendererProps } from "@/components/ui/document-viewer-renderer"
import { DocumentFailed } from "@/components/ui/document-viewer-states"
import { ScrollArea, ScrollAreaCorner, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import {
  PAGE_GAP,
  PAGE_PADDING,
  pdfFileOf,
  usePdfCanvas,
  usePdfFile,
  usePdfPages,
  usePdfSearch,
  type PdfFile,
} from "@/components/ui/use-document-viewer-pdf"
import { usePdfHighlights } from "@/components/ui/use-document-viewer-pdf-highlights"
import { cssVars } from "@/lib/utils"

// Spec: pdf.js's text layer (web/pdf_viewer.css of pdfjs-dist), trimmed to what selection and find need: transparent
// text placed and scaled over the canvas by the custom properties pdf.js sets on each span.
const textLayerCss = `.hiddenCanvasElement{position:absolute;top:0;left:0;width:0;height:0;display:none}[data-slot=document-viewer-text-layer]{position:absolute;inset:0;overflow:clip;line-height:1;text-align:initial;-webkit-text-size-adjust:none;text-size-adjust:none;forced-color-adjust:none;transform-origin:0 0;caret-color:CanvasText;z-index:0;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor)*var(--min-font-size));--min-font-size-inv:calc(1/var(--min-font-size))}[data-slot=document-viewer-text-layer] :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0% 0%}[data-slot=document-viewer-text-layer]>:not(.markedContent),[data-slot=document-viewer-text-layer] .markedContent span:not(.markedContent){z-index:1;--font-height:0;font-size:calc(var(--text-scale-factor)*var(--font-height));--scale-x:1;--rotate:0deg;transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}[data-slot=document-viewer-text-layer] .markedContent{display:contents}[data-slot=document-viewer-text-layer] span[role=img]{user-select:none;cursor:default}[data-slot=document-viewer-text-layer] ::selection{background:color-mix(in srgb,AccentColor,transparent 75%)}[data-slot=document-viewer-text-layer] br::selection{background:transparent}[data-slot=document-viewer-text-layer] .endOfContent{display:block;position:absolute;inset:100% 0 0;z-index:0;cursor:default;user-select:none}${highlightCss}`

type PageProps = {
  file: PdfFile
  number: number
  count: number
  top: number
  scale: number
  labels: DocumentViewerLabels
  onText: (page: number, layer: TextLayer | undefined) => void
  onSize: () => void
}

// Perf: a page renders again only when its place or the scale changes; scrolling renders the list, not the pages.
const PdfPage = memo(function PdfPage({ file, number, count, top, scale, labels, onText, onSize }: PageProps) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [textLayer, setTextLayer] = useState<HTMLDivElement | null>(null)
  usePdfCanvas({
    file,
    number,
    scale,
    canvas,
    textLayer,
    onSize,
    onText: (layer) => {
      onText(number, layer)
    },
  })
  const size = file.sizes.get(number) ?? file.first
  return (
    <div
      data-index={number - 1}
      data-slot="document-viewer-page-frame"
      style={{ transform: `translateY(${String(top)}px)`, paddingBottom: PAGE_GAP }}
      className="absolute inset-x-0 top-0 flex justify-center"
    >
      <div
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a page of the document, not a form section: a fieldset would add form semantics
        role="group"
        aria-label={labels.pageLabel(number, count)}
        data-slot="document-viewer-page"
        data-page={number}
        style={{
          ...cssVars({ "--total-scale-factor": scale }),
          width: size.width * scale,
          height: size.height * scale,
        }}
        className="relative shrink-0 overflow-hidden bg-white shadow-surface"
      >
        <canvas ref={setCanvas} aria-hidden="true" className="absolute inset-0 size-full" />
        <div ref={setTextLayer} data-slot="document-viewer-text-layer" />
      </div>
    </div>
  )
})

function PdfPages({ api, state, document, labels, file }: DocumentRendererProps & { file: PdfFile }) {
  usePdfFile(document, file)
  const { items, scale, connect, totalHeight, totalWidth, resized, scrollToPage, scroller } = usePdfPages(
    file,
    api,
    state.zoom,
  )
  const matches = usePdfSearch(file, state.query, api)
  const highlights = usePdfHighlights({
    file,
    matches,
    match: state.match,
    jump: { count: state.jump, to: state.jumpTo, page: state.page },
    scroller,
    scrollToPage,
  })
  const count = file.document.numPages
  return (
    <ScrollArea className="flex min-h-0 flex-1 flex-col bg-muted">
      <style href="eskais-document-viewer-pdf" precedence="default">
        {textLayerCss}
      </style>
      <ScrollAreaViewport
        ref={connect}
        // Perf: contain-strict, so pages coming and going lay out only inside the viewport.
        className="min-h-0 flex-1 overscroll-contain contain-strict"
        render={(viewport) => <div {...viewport} data-slot="document-viewer-pages-viewport" />}
      >
        <div
          role="document"
          aria-label={document.name || labels.document}
          data-slot="document-viewer-pdf"
          style={{ height: totalHeight + PAGE_PADDING * 2, width: totalWidth }}
          className="relative min-w-full"
        >
          <div className="absolute inset-x-0" style={{ top: PAGE_PADDING }}>
            {items.map((item) => (
              <PdfPage
                key={item.key}
                file={file}
                number={item.index + 1}
                count={count}
                top={item.start}
                scale={scale}
                labels={labels}
                onText={highlights.onText}
                onSize={resized}
              />
            ))}
          </div>
        </div>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar data-agent-hidden="" />
      <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      <ScrollAreaCorner />
    </ScrollArea>
  )
}

function DocumentViewerPdf(props: DocumentRendererProps) {
  const file = use(pdfFileOf(props.document, props.pdf))
  if (file instanceof Error) return <DocumentFailed labels={props.labels} />
  return <PdfPages {...props} file={file} />
}

export { DocumentViewerPdf }
