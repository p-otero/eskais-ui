"use client"

import { useEffect, useEffectEvent } from "react"

const MOVED_PX = 1
const OPEN_STATE = "open"
const visibilityOptions: IntersectionObserverInit & { trackVisibility: boolean; delay: number } = {
  threshold: [0, 1],
  trackVisibility: true,
  delay: 100,
}
const layers = "[role=dialog], [role=alertdialog], [aria-modal=true], dialog, [popover]"

function overlaps(a: DOMRect, b: DOMRect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

function ancestorsOf(element: Element) {
  const list: Element[] = []
  for (let node = element.parentElement; node; node = node.parentElement) list.push(node)
  return list
}

/**
 * Calls `onShift` whenever the actions could have come under a finger or a pointer that was aimed elsewhere: on mount,
 * when they move (a scroll, content above growing), come into view, come out from under a dialog or a popup that
 * covered them, or the page comes back to the front. Presses that follow too closely are ignored by the caller.
 */
function useToolApprovalGuard(actions: HTMLElement | null, onShift: () => void) {
  const shift = useEffectEvent(onShift)

  useEffect(() => {
    if (!actions) return undefined
    const doc = actions.ownerDocument
    const view = doc.defaultView ?? window
    shift()

    let last: DOMRect | null = null
    const moved = () => {
      const box = actions.getBoundingClientRect()
      const before = last
      last = box
      if (before && (Math.abs(before.top - box.top) > MOVED_PX || Math.abs(before.left - box.left) > MOVED_PX)) shift()
    }

    const resize = new ResizeObserver(() => {
      moved()
    })
    for (const element of [actions, ...ancestorsOf(actions)]) resize.observe(element)

    let shown = false
    const intersection =
      typeof IntersectionObserver === "function"
        ? new IntersectionObserver(([entry]) => {
            const covered = entry !== undefined && "isVisible" in entry && entry.isVisible === false
            const visible = Boolean(entry?.isIntersecting) && !covered
            if (visible && !shown) shift()
            shown = visible
          }, visibilityOptions)
        : null
    intersection?.observe(actions)

    const onScroll = (event: Event) => {
      const target = event.target
      if (target === doc || (target instanceof Node && target.contains(actions))) shift()
    }

    const covering = new WeakSet<Element>()
    const onToggle = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || target.contains(actions)) return
      const open = "newState" in event && event.newState === OPEN_STATE
      if (open && overlaps(target.getBoundingClientRect(), actions.getBoundingClientRect())) covering.add(target)
      if (!open && covering.has(target)) {
        covering.delete(target)
        shift()
      }
    }
    const onClose = (event: Event) => {
      if (event.target instanceof Element && !event.target.contains(actions)) shift()
    }

    let layer: Element | null = null
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : null
      const next = target?.closest(layers) ?? null
      if (layer && layer !== next && !layer.contains(actions)) shift()
      layer = next
    }
    const onVisible = () => {
      if (!doc.hidden) shift()
    }

    doc.addEventListener("scroll", onScroll, { capture: true, passive: true })
    doc.addEventListener("toggle", onToggle, true)
    doc.addEventListener("close", onClose, true)
    doc.addEventListener("focusin", onFocusIn)
    doc.addEventListener("visibilitychange", onVisible)
    const onFront = () => {
      shift()
    }
    view.addEventListener("focus", onFront)
    view.addEventListener("pageshow", onFront)
    return () => {
      resize.disconnect()
      intersection?.disconnect()
      doc.removeEventListener("scroll", onScroll, { capture: true })
      doc.removeEventListener("toggle", onToggle, true)
      doc.removeEventListener("close", onClose, true)
      doc.removeEventListener("focusin", onFocusIn)
      doc.removeEventListener("visibilitychange", onVisible)
      view.removeEventListener("focus", onFront)
      view.removeEventListener("pageshow", onFront)
    }
  }, [actions])
}

export { useToolApprovalGuard }
