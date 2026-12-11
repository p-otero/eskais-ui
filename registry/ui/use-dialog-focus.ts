"use client"

import { useEffect, useLayoutEffect, useRef, type FocusEvent, type RefObject } from "react"

type FocusMemory = { opener: HTMLElement | null; movedBeforeOpen: boolean }

function focusedElement() {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

function openModals() {
  const modals = [...document.querySelectorAll('[aria-modal="true"]')]
  try {
    modals.push(...document.querySelectorAll("dialog:modal"))
  } catch {
    // Workaround: engines without :modal (jsdom) still see modals by aria-modal.
  }
  return modals.filter((modal) => !modal.hasAttribute("data-ending-style"))
}

function mayReturnFocus(own: Element | null, active: Element | null = focusedElement()) {
  if (active) return own?.contains(active) ?? false
  return !openModals().some((modal) => modal !== own && !own?.contains(modal))
}

/** Records the focused element once, on mount. */
function useRecordOpener(memoryRef: RefObject<FocusMemory>) {
  const recorded = useRef(false)
  useLayoutEffect(() => {
    if (recorded.current) return
    recorded.current = true
    memoryRef.current = { opener: focusedElement(), movedBeforeOpen: false }
  }, [memoryRef])
}

/** Notes, once, whether focus moved away from the recorded opener between the two markers' layout effects. */
function useRecordFocusMove(memoryRef: RefObject<FocusMemory>) {
  const checked = useRef(false)
  useLayoutEffect(() => {
    if (checked.current) return
    checked.current = true
    memoryRef.current = { ...memoryRef.current, movedBeforeOpen: focusedElement() !== memoryRef.current.opener }
  }, [memoryRef])
}

/**
 * When the on-screen keyboard comes up, the content shrinks to the part of the page above it (`data-dialog-keyboard`
 * on a dialog's content, UI SDK's `data-keyboard` on a drawer's viewport), which can leave the field typed in below the fold of
 * the content's scroll area. Scrolls it back into view once the new size is laid out.
 */
function useFocusAboveKeyboard(contentRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return undefined
    let frame = 0
    const reveal = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const content = contentRef.current
        const active = focusedElement()
        if (active && content?.closest("[data-keyboard], [data-dialog-keyboard]") && content.contains(active)) {
          active.scrollIntoView({ block: "nearest", inline: "nearest" })
        }
      })
    }
    viewport.addEventListener("resize", reveal)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener("resize", reveal)
    }
  }, [contentRef])
}

function scrollsToReveal(element: Element, scroller: Element) {
  const box = scroller.getBoundingClientRect()
  const rect = element.getBoundingClientRect()
  const style = getComputedStyle(scroller)
  const top = box.top + scroller.clientTop + (Number.parseFloat(style.scrollPaddingTop) || 0)
  const bottom =
    box.top + scroller.clientTop + scroller.clientHeight - (Number.parseFloat(style.scrollPaddingBottom) || 0)
  const canScrollDown = scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 0.5
  return (rect.top < top - 0.5 && scroller.scrollTop > 0) || (rect.bottom > bottom + 0.5 && canScrollDown)
}

/**
 * Handlers for a scroll area: a field that keyboard or code focuses scrolls whole into view, inside the scroll padding.
 * A press keeps the browser's own scrolling, so nothing moves under the pointer.
 */
function useRevealFocused() {
  const pressed = useRef(false)
  return {
    onPointerDown: () => {
      pressed.current = true
    },
    onKeyDown: () => {
      pressed.current = false
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      const scroller = event.currentTarget
      const target = event.target
      if (pressed.current) {
        pressed.current = false
        return
      }
      // Workaround: WebKit scrolls a text field only until its caret's line shows, which leaves the rest of a
      // textarea below the edge; the browser's own scroll has run by the next frame.
      requestAnimationFrame(() => {
        if (document.activeElement === target && scroller.contains(target) && scrollsToReveal(target, scroller)) {
          target.scrollIntoView({ block: "nearest", inline: "nearest" })
        }
      })
    },
  }
}

function scrollLocked(element: Element) {
  return /hidden|clip/.test(getComputedStyle(element).overflow)
}

function pageLocked() {
  return scrollLocked(document.documentElement) || scrollLocked(document.body)
}

/**
 * Puts the page back where it was when something scrolls it while the dialog is open and the page is locked. WebKit
 * scrolls it for the text selection UI SDK makes in a field it focuses (0.1.0-beta.10, opening by controller, as
 * from a menu item), although the field is in a fixed dialog, so the page moves under the backdrop.
 */
function useKeepPageStill(contentRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let x = window.scrollX
    let y = window.scrollY
    const restore = () => {
      if (contentRef.current?.hasAttribute("data-open") && pageLocked()) {
        if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y)
        return
      }
      x = window.scrollX
      y = window.scrollY
    }
    window.addEventListener("scroll", restore)
    return () => {
      window.removeEventListener("scroll", restore)
    }
  }, [contentRef])
}

export {
  focusedElement,
  mayReturnFocus,
  useFocusAboveKeyboard,
  useKeepPageStill,
  useRecordFocusMove,
  useRecordOpener,
  useRevealFocused,
}
export type { FocusMemory }
