"use client"

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react"

import { prefersReducedMotion } from "@/components/ui/use-media-query"
import type { StepTarget } from "@/lib/page-step"
import { createLookup, lookUp } from "@/lib/page-step-agent"
import { onPageChange, type PageChangeOptions } from "@/lib/page-step-changes"
import { elementOfLocated, locate, Place, readingOf, type Located } from "@/lib/page-step-locate"

const anchorProperty = "anchor-name"

function anchorNames(element: HTMLElement) {
  const names = element.style.getPropertyValue(anchorProperty).split(",")
  return names.map((name) => name.trim()).filter((name) => name !== "")
}

function setAnchorNames(element: HTMLElement, names: string[]) {
  if (names.length === 0) element.style.removeProperty(anchorProperty)
  else element.style.setProperty(anchorProperty, names.join(", "))
}

/**
 * Names an element as a CSS anchor: the browser then keeps what points at that name on the element as it scrolls and
 * resizes. The name stays when the element changes, so a mark can travel from one to the next.
 */
function useAnchorName(element: HTMLElement | undefined) {
  const name = `--assistant-${useId().replace(/[^\w-]/g, "")}`
  useLayoutEffect(() => {
    if (!element) return undefined
    setAnchorNames(element, [...anchorNames(element), name])
    return () => {
      setAnchorNames(
        element,
        anchorNames(element).filter((each) => each !== name),
      )
    }
  }, [element, name])
  return name
}

const outlineAttribute = "data-assistant-mark"

/** Draws a mark as the control's own outline, which nothing has to place or keep in step. */
function useOutlineMark(element: HTMLElement, look: string) {
  useLayoutEffect(() => {
    element.setAttribute(outlineAttribute, look)
    return () => {
      element.removeAttribute(outlineAttribute)
    }
  }, [element, look])
}

const fieldSelector = "input, textarea, select, [role='combobox'], [contenteditable='true']"

/** Whether the person is in the field, whose own focused edge the mark then takes the place of. */
function useFieldFocus(element: HTMLElement) {
  const focus = useMemo(
    () => ({
      subscribe: (notify: () => void) => {
        element.addEventListener("focusin", notify)
        element.addEventListener("focusout", notify)
        return () => {
          element.removeEventListener("focusin", notify)
          element.removeEventListener("focusout", notify)
        }
      },
      get: () => {
        const active = element.ownerDocument.activeElement
        return active !== null && element.contains(active) && active.matches(fieldSelector)
      },
    }),
    [element],
  )
  return useSyncExternalStore(focus.subscribe, focus.get)
}

function hasEdge(element: HTMLElement) {
  const { borderTopWidth, borderRadius } = getComputedStyle(element)
  return Number.parseFloat(borderTopWidth) > 0 && Number.parseFloat(borderRadius) > 0
}

/** The box a person sees as the control: a field's own edge, without the hint or the buttons its component adds around. */
function frameOf(element: HTMLElement | undefined): HTMLElement | undefined {
  const field = element?.querySelector<HTMLElement>(fieldSelector)
  if (!element || !field || hasEdge(element)) return element
  for (let box: HTMLElement | null = field; box && box !== element; box = box.parentElement) {
    if (hasEdge(box)) return box
  }
  return element
}

function scrollToControl(element: HTMLElement) {
  element.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" })
}

const mostlySeen = { threshold: 0.6 }
const inUpperPart = { rootMargin: "0px 0px -60% 0px" }

function useCrossing(
  element: HTMLElement | undefined,
  options: IntersectionObserverInit,
  onFirst?: (isCrossing: boolean, element: HTMLElement) => void,
) {
  const [seen, setSeen] = useState<{ element: HTMLElement; isCrossing: boolean } | null>(null)
  const tellFirst = useEffectEvent((isCrossing: boolean, of: HTMLElement) => onFirst?.(isCrossing, of))
  useEffect(() => {
    if (!element || typeof IntersectionObserver !== "function") return undefined
    let isFirst = true
    const observer = new IntersectionObserver((entries) => {
      const isCrossing = entries.at(-1)?.isIntersecting ?? false
      setSeen({ element, isCrossing })
      if (isFirst) tellFirst(isCrossing, element)
      isFirst = false
    }, options)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [element, options])
  return seen !== null && seen.element === element ? seen.isCrossing : undefined
}

function bringIntoView(isSeen: boolean, element: HTMLElement) {
  if (!isSeen) scrollToControl(element)
}

/** Whether an element can be seen. It's brought into view once, when it arrives. */
function useInView(element: HTMLElement | undefined) {
  return useCrossing(element, mostlySeen, bringIntoView)
}

/** Whether an element is where a phone shows an assistant's card, which then goes to the other end. */
function useInUpperPart(element: HTMLElement | undefined) {
  return useCrossing(element, inUpperPart)
}

function saysTheSame(a: Located, b: Located) {
  return (
    a.place === b.place &&
    elementOfLocated(a) === elementOfLocated(b) &&
    JSON.stringify(readingOf(a)) === JSON.stringify(readingOf(b))
  )
}

const nowhere: readonly Located[] = []

function createLocator(targets: readonly StepTarget[], options: PageChangeOptions) {
  const find = () => (targets.length > 1 ? createLookup() : lookUp)
  let seen: readonly Located[] = nowhere
  return {
    subscribe: (notify: () => void) => {
      let isStopped = false
      const look = async () => {
        const lookup = find()
        const located = await Promise.all(targets.map((target) => locate(target, lookup)))
        if (isStopped) return
        if (seen.length > 0 && located.every((each, index) => saysTheSame(each, seen[index]!))) return
        seen = located
        notify()
      }
      if (targets.length === 0) return () => {}
      void look()
      const unsubscribe = onPageChange(() => void look(), options)
      return () => {
        isStopped = true
        unsubscribe()
      }
    },
    get: () => seen,
  }
}

const onServer = () => nowhere

/** Where many controls are and what they hold, read in one go each time the page changes. Empty until the first look. */
function useLocatedAll(
  targets: readonly StepTarget[],
  { whenTyped = true }: PageChangeOptions = {},
): readonly Located[] {
  const key = `${String(whenTyped)}${JSON.stringify(targets)}`
  const [held, setHeld] = useState(() => ({ key, locator: createLocator(targets, { whenTyped }) }))
  const isSame = held.key === key
  if (!isSame) setHeld({ key, locator: createLocator(targets, { whenTyped }) })
  const { subscribe, get } = held.locator
  const located = useSyncExternalStore(subscribe, get, onServer)
  return isSame ? located : nowhere
}

const unseen: Located = { place: Place.missing }

/** Where a control is, kept up to date as the page changes. */
function useLocated(target: StepTarget | undefined): Located {
  return useLocatedAll(target ? [target] : [])[0] ?? unseen
}

export {
  frameOf,
  scrollToControl,
  useAnchorName,
  useFieldFocus,
  useInUpperPart,
  useInView,
  useLocated,
  useLocatedAll,
  useOutlineMark,
}
