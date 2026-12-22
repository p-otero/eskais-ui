"use client"

import { useCallback, useEffect, useRef, type CSSProperties, type RefObject } from "react"

import { layerOf, useVisualViewportBox } from "@/components/ui/use-dialog-viewport"
import { useMobileNavHeight } from "@/components/ui/use-mobile-nav-height"

const CLEARANCE_PX = 8
const FIXED = "fixed" satisfies CSSProperties["position"]
const px = (value: number) => `${String(Math.ceil(value))}px`

function scrollerOf(element: Element) {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node
  }
  return document.scrollingElement
}

function revealAbove(panel: HTMLElement, field: Element) {
  const bar = panel.getBoundingClientRect()
  const box = field.getBoundingClientRect()
  const below = Number.parseFloat(getComputedStyle(field).scrollMarginBottom) || 0
  const covered = box.bottom + Math.max(CLEARANCE_PX, below) - bar.top
  if (covered <= 0 || getComputedStyle(panel).position !== FIXED) return
  const room = Math.max(0, box.top - (window.visualViewport?.offsetTop ?? 0))
  scrollerOf(field)?.scrollBy({ top: Math.min(covered, room), behavior: "instant" })
}

function useReservedSpace(panelRef: RefObject<HTMLElement | null>, spacerRef: RefObject<HTMLElement | null>) {
  const navHeight = useRef(0)
  const panelHeight = useRef(0)

  const publish = useCallback(() => {
    const panel = panelRef.current
    const spacer = spacerRef.current
    if (!panel || !spacer) return
    const root = document.documentElement
    const fixed = getComputedStyle(panel).position === FIXED
    spacer.style.setProperty("--action-bar-height", px(panelHeight.current))
    if (!fixed) {
      root.style.removeProperty("--bottom-bar-inset")
      root.style.removeProperty("scroll-padding-bottom")
      return
    }
    const inset = px(panelHeight.current + navHeight.current)
    root.style.setProperty("--bottom-bar-inset", inset)
    root.style.setProperty("scroll-padding-bottom", inset)
  }, [panelRef, spacerRef])

  useMobileNavHeight((height) => {
    navHeight.current = height
    if (height > 0) spacerRef.current?.style.setProperty("--action-bar-nav", px(height))
    else spacerRef.current?.style.removeProperty("--action-bar-nav")
    publish()
  })

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return undefined
    const observer = new ResizeObserver(([entry]) => {
      panelHeight.current = entry?.borderBoxSize[0]?.blockSize ?? 0
      publish()
    })
    observer.observe(panel, { box: "border-box" })
    return () => {
      observer.disconnect()
      document.documentElement.style.removeProperty("--bottom-bar-inset")
      document.documentElement.style.removeProperty("scroll-padding-bottom")
    }
  }, [panelRef, publish])
}

function coveredByKeyboard(panel: HTMLElement) {
  const viewport = window.visualViewport
  if (!viewport || !panel.hasAttribute("data-dialog-keyboard")) return 0
  return Math.max(0, document.documentElement.clientHeight - viewport.offsetTop - viewport.height)
}

function useFocusedFieldClear(panelRef: RefObject<HTMLElement | null>, spacerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let frame = 0
    const follow = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const panel = panelRef.current
        const field = document.activeElement
        if (!panel) return
        spacerRef.current?.style.setProperty("--action-bar-keyboard", px(coveredByKeyboard(panel)))
        if (!field || field === document.body || panel.contains(field)) return
        if (layerOf(field) !== layerOf(panel) || !panel.checkVisibility({ visibilityProperty: true })) return
        revealAbove(panel, field)
      })
    }
    document.addEventListener("focusin", follow)
    document.addEventListener("focusout", follow)
    window.visualViewport?.addEventListener("resize", follow)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("focusin", follow)
      document.removeEventListener("focusout", follow)
      window.visualViewport?.removeEventListener("resize", follow)
    }
  }, [panelRef, spacerRef])
}

/**
 * Keeps a bottom bar above the software keyboard and the bottom navigation, the space it covers free at the end of the
 * page and below what's scrolled into view, and the focused field clear of it.
 */
function useActionBar(panelRef: RefObject<HTMLElement | null>, spacerRef: RefObject<HTMLElement | null>) {
  useVisualViewportBox(panelRef, undefined, true)
  useReservedSpace(panelRef, spacerRef)
  useFocusedFieldClear(panelRef, spacerRef)
}

export { useActionBar }
