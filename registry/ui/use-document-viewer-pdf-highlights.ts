import type { TextLayer } from "pdfjs-dist"
import { useCallback, useEffect, useEffectEvent, useState } from "react"

import { paintMatches, rangeOver } from "@/components/ui/document-viewer-highlights"
import { textOf, type PdfFile, type PdfMatch } from "@/components/ui/use-document-viewer-pdf"
import { DocumentJump } from "@/components/ui/document-viewer-primitive"

type HighlightOptions = {
  file: PdfFile
  matches: readonly PdfMatch[]
  match: number
  jump: { count: number; to: typeof DocumentJump.page | typeof DocumentJump.match; page: number }
  scroller: HTMLElement | null
  scrollToPage: (page: number) => void
}

async function rangesOn(file: PdfFile, page: number, layer: TextLayer, matches: readonly PdfMatch[]) {
  const text = await textOf(file, page)
  const nodes = layer.textDivs.flatMap((div, index) => {
    const node = div.firstChild
    return node instanceof Text ? [{ node, start: text.starts[index] ?? 0 }] : []
  })
  return matches
    .filter((found) => found.page === page)
    .map((found) => ({ found, range: rangeOver(nodes, found.start, found.end) }))
}

function scrollIntoScroller(scroller: HTMLElement, range: Range) {
  const box = range.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  const top = scroller.scrollTop + box.top - view.top - scroller.clientHeight / 2 + box.height / 2
  const left = scroller.scrollLeft + box.left - view.left - scroller.clientWidth / 2 + box.width / 2
  scroller.scrollTo({ top: Math.max(0, top), left: Math.max(0, left) })
}

/**
 * Paints the search's matches on the pages whose text layer is in the page, and shows the current one: its page is
 * scrolled in first, then the match itself once the page's text is laid out. Also scrolls to `page` when asked to.
 */
function usePdfHighlights({ file, matches, match, jump, scroller, scrollToPage }: HighlightOptions) {
  const [layers, setLayers] = useState<ReadonlyMap<number, TextLayer>>(() => new Map())
  const [owner] = useState(() => ({}))
  const [shown, setShown] = useState(0)
  const onText = useCallback((page: number, layer: TextLayer | undefined) => {
    setLayers((current) => {
      if (current.get(page) === layer) return current
      const next = new Map(current)
      if (layer) next.set(page, layer)
      else next.delete(page)
      return next
    })
  }, [])

  const current = matches[match]
  const pending = jump.to === DocumentJump.match && jump.count > shown ? jump.count : undefined
  useEffect(() => {
    if (matches.length === 0) {
      paintMatches(owner, [], [])
      return
    }
    let cancelled = false
    void Promise.all([...layers].map(([page, layer]) => rangesOn(file, page, layer, matches))).then((perPage) => {
      if (cancelled) return
      const all: Range[] = []
      const now: Range[] = []
      for (const { found, range } of perPage.flat()) {
        if (!range) continue
        if (found === current) now.push(range)
        else all.push(range)
      }
      paintMatches(owner, all, now)
      if (pending !== undefined && current && now[0] && scroller && layers.has(current.page)) {
        scrollIntoScroller(scroller, now[0])
        setShown(pending)
      }
    })
    return () => {
      cancelled = true
    }
  }, [file, layers, matches, current, owner, pending, scroller])
  useEffect(
    () => () => {
      paintMatches(owner, [], [])
    },
    [owner],
  )

  const show = useEffectEvent(() => {
    if (jump.to === DocumentJump.page) {
      scrollToPage(jump.page)
      return
    }
    if (!current) return
    if (!layers.has(current.page)) scrollToPage(current.page)
  })
  useEffect(() => {
    if (jump.count > 0) show()
  }, [jump.count])
  const opening = useEffectEvent(() => {
    if (jump.count === 0 && jump.page > 1) scrollToPage(jump.page)
  })
  useEffect(() => {
    if (scroller) opening()
  }, [scroller])

  return { onText }
}

export { usePdfHighlights }
