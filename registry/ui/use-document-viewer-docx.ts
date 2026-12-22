import { renderAsync } from "docx-preview"
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useState } from "react"

import { highlightCss, paintMatches, rangeOver } from "@/components/ui/document-viewer-highlights"
import type { DocumentViewerApi } from "@/components/ui/document-viewer-renderer"
import type { LoadedDocument } from "@/components/ui/document-viewer-source"
import { useWidth } from "@/components/ui/use-document-viewer-source"
import { DocumentJump } from "@/components/ui/document-viewer-primitive"

const PADDING = 16

// Spec: docx-preview's own rules draw a grey stage behind white pages; the viewer's stage is its muted surface, and
// pages keep the paper white a Word document is written on.
const shadowCss = `:host{display:block}.docx-wrapper{background:transparent!important;padding:${String(PADDING)}px!important;gap:${String(PADDING)}px}.docx-wrapper>section.docx{margin:0!important;box-shadow:var(--surface-shadow)!important;color:#000}a{color:inherit}${highlightCss}`

const safeLink = /^(?:https?:|mailto:|#)/iu
const safeSource = /^(?:blob:|data:image\/)/iu
const cssUrl = /url\(\s*(['"]?)(.*?)\1\s*\)/giu
const cssImport = /@import[^;]*;?/giu
const removed = "script,iframe,frame,object,embed,link,meta,base,form,input,button,textarea,select,svg foreignObject"

function cleanCss(css: string) {
  return css
    .replace(cssImport, "")
    .replace(cssUrl, (whole, _quote: string, url: string) => (safeSource.test(url.trim()) ? whole : "none"))
}

// Security: a .docx is untrusted input. docx-preview builds elements, not HTML, but a document still carries link
// targets, image sources and style text of its own, so anything that runs code or loads from elsewhere is dropped.
function sanitize(root: ShadowRoot) {
  for (const element of root.querySelectorAll(removed)) element.remove()
  for (const element of root.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase()
      const value = attribute.value.trim()
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction") element.removeAttribute(attribute.name)
      else if ((name === "href" || name === "xlink:href") && !safeLink.test(value))
        element.removeAttribute(attribute.name)
      else if ((name === "src" || name === "srcset" || name === "poster") && !safeSource.test(value))
        element.removeAttribute(attribute.name)
      else if (name === "style" && /url\(|@import|expression\(/iu.test(value))
        element.setAttribute("style", cleanCss(attribute.value))
    }
    if (element.localName === "a" && element.hasAttribute("href") && !element.getAttribute("href")!.startsWith("#")) {
      element.setAttribute("target", "_blank")
      element.setAttribute("rel", "noopener noreferrer nofollow")
    }
  }
  for (const style of root.querySelectorAll("style")) style.textContent = cleanCss(style.textContent)
}

type DocxView = { root: ShadowRoot; body: HTMLElement; wrapper: HTMLElement; sections: HTMLElement[]; width: number }

/**
 * Renders the document into a shadow root of `host`: its styles can't reach the page and the page's can't reach it.
 * The pages stay hidden until links, sources and styles are cleaned, and show in the commit that takes the loading
 * placeholder away: shown earlier, their text painted over it.
 */
function useDocxRender(loaded: LoadedDocument, host: HTMLElement | null) {
  const [state, setState] = useState<{ host: HTMLElement; view: DocxView } | { host: HTMLElement; error: Error }>()
  useEffect(() => {
    if (!host) return
    let cancelled = false
    const root = host.shadowRoot ?? host.attachShadow({ mode: "open" })
    const styles = host.ownerDocument.createElement("div")
    const body = host.ownerDocument.createElement("div")
    const own = host.ownerDocument.createElement("style")
    own.textContent = shadowCss
    body.style.visibility = "hidden"
    root.replaceChildren(own, styles, body)
    const onClick = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href^='#']") : null
      if (!link) return
      event.preventDefault()
      const id = decodeURIComponent(link.getAttribute("href")!.slice(1))
      const target = root.getElementById(id) ?? root.querySelector(`[name="${CSS.escape(id)}"]`)
      target?.scrollIntoView({ block: "start" })
    }
    root.addEventListener("click", onClick)
    renderAsync(loaded.bytes, body, styles, {
      className: "docx",
      inWrapper: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      ignoreFonts: true,
      renderAltChunks: false,
      renderComments: false,
      renderChanges: false,
      useBase64URL: false,
      experimental: false,
    }).then(
      () => {
        if (cancelled) return
        sanitize(root)
        const wrapper = body.querySelector<HTMLElement>(".docx-wrapper") ?? body
        const sections = [...wrapper.querySelectorAll<HTMLElement>(":scope > section.docx")]
        const width = Math.max(1, ...sections.map((section) => section.offsetWidth))
        setState({ host, view: { root, body, wrapper, sections, width } })
      },
      (reason: unknown) => {
        if (cancelled) return
        root.replaceChildren(own)
        setState({ host, error: reason instanceof Error ? reason : new Error(String(reason)) })
      },
    )
    return () => {
      cancelled = true
      root.removeEventListener("click", onClick)
    }
  }, [loaded, host])
  const view = state?.host === host && "view" in state ? state.view : undefined
  useLayoutEffect(() => {
    if (view) showPages(view)
  }, [view])
  return state?.host === host ? state : undefined
}

function showPages(view: DocxView) {
  view.body.style.visibility = ""
}

function zoomPages(view: DocxView, scale: number) {
  view.wrapper.style.zoom = String(scale)
}

/**
 * Pages, zoom and the page in view: the scale goes on the pages' wrapper as CSS `zoom`, the top of every page is
 * read once per layout (render, zoom, resize) and the scroll handler only compares numbers.
 */
function useDocxPages(
  view: DocxView | undefined,
  scroller: HTMLElement | null,
  api: DocumentViewerApi,
  zoom: number | "fit-width",
) {
  const width = useWidth(scroller)
  const fit = view && width > 0 ? Math.max(0.25, (width - PADDING * 2) / view.width) : 1
  const scale = zoom === "fit-width" ? Math.round(fit * 1000) / 1000 : zoom
  const [tops, setTops] = useState<readonly number[]>([])
  useLayoutEffect(() => {
    if (!view || !scroller) return
    zoomPages(view, scale)
    const measure = () => {
      const origin = scroller.getBoundingClientRect().top - scroller.scrollTop
      setTops(view.sections.map((section) => section.getBoundingClientRect().top - origin))
    }
    measure()
    if (typeof ResizeObserver !== "function") return
    const observer = new ResizeObserver(measure)
    observer.observe(view.wrapper)
    return () => {
      observer.disconnect()
    }
  }, [view, scroller, scale])
  useEffect(() => {
    if (view) api.report({ pageCount: view.sections.length, sheets: [] })
  }, [api, view])
  useEffect(() => {
    api.report({ scale })
  }, [api, scale])
  const inView = useEffectEvent((element: HTMLElement) => {
    const probe = element.scrollTop + element.clientHeight * 0.3
    let page = 1
    tops.forEach((top, index) => {
      if (top <= probe) page = index + 1
    })
    api.pageInView(page)
  })
  useEffect(() => {
    if (!scroller) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        inView(scroller)
      })
    }
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", onScroll)
    }
  }, [scroller])
  return {
    scrollToPage: (page: number) => {
      const top = tops[page - 1]
      if (scroller && top !== undefined) scroller.scrollTo({ top: Math.max(0, top - PADDING) })
    },
  }
}

function textNodes(root: Node) {
  const nodes: { node: Text; start: number }[] = []
  let text = ""
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text) || node.data === "") continue
    if (node.parentElement?.closest("style")) continue
    nodes.push({ node, start: text.length })
    text += node.data
  }
  return { nodes, text }
}

function rangesOf(view: DocxView, query: string) {
  const needle = query.trim().toLocaleLowerCase()
  const ranges: Range[] = []
  if (needle === "") return ranges
  const { nodes, text } = textNodes(view.wrapper)
  const haystack = text.toLocaleLowerCase()
  if (haystack.length !== text.length) return ranges
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    const range = rangeOver(nodes, at, at + needle.length)
    if (range) ranges.push(range)
  }
  return ranges
}

/** Finds the query in the document's text, across the runs Word splits words into, and paints and shows matches. */
function useDocxSearch(
  view: DocxView | undefined,
  scroller: HTMLElement | null,
  api: DocumentViewerApi,
  query: string,
  match: number,
  jump: { count: number; to: typeof DocumentJump.page | typeof DocumentJump.match; page: number },
  scrollToPage: (page: number) => void,
) {
  const [owner] = useState(() => ({}))
  const ranges = useMemo(() => (view ? rangesOf(view, query) : []), [view, query])
  useEffect(() => {
    if (view) api.reportMatches(ranges.length)
  }, [api, view, ranges])
  useEffect(() => {
    const current = ranges[match]
    paintMatches(
      owner,
      ranges.filter((range) => range !== current),
      current ? [current] : [],
    )
  }, [owner, ranges, match])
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
    const current = ranges[match]
    if (!current || !scroller) return
    const box = current.getBoundingClientRect()
    const frame = scroller.getBoundingClientRect()
    scroller.scrollTo({
      top: Math.max(0, scroller.scrollTop + box.top - frame.top - scroller.clientHeight / 2),
      left: Math.max(0, scroller.scrollLeft + box.left - frame.left - scroller.clientWidth / 2),
    })
  })
  useEffect(() => {
    if (jump.count > 0) show()
  }, [jump.count])
  const opening = useEffectEvent(() => {
    if (jump.count === 0 && jump.page > 1) scrollToPage(jump.page)
  })
  useEffect(() => {
    if (view) opening()
  }, [view])
}

export { sanitize, useDocxPages, useDocxRender, useDocxSearch }
