"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type Ref,
  type RefObject,
} from "react"

import type * as Morph from "@/lib/morph"
import type { MorphFrom } from "@/lib/morph"

type OpenChangeDetails = { readonly canceled: boolean }

type MorphLink = {
  /** The content element while its ref holds it. */
  content: HTMLElement | null
  /** The content a morph ran on, which the content's unmount ends after its ref has let go. */
  shown: HTMLElement | null
  /** Whether the content is open, as the last morph saw it. */
  open: boolean
  /** Whether `onOpenChange` already played this close, before the popup began its exit. */
  closing: boolean
}

type MorphScope = { linkRef: RefObject<MorphLink>; from: MorphFrom }

const MorphContext = createContext<MorphScope | null>(null)

const ENDING_ATTRIBUTE = "data-ending-style"
const OPEN_ATTRIBUTE = "data-open"

let morph: typeof Morph | undefined
let loading: Promise<void> | undefined

// Perf: the morph loads once a popup that uses it mounts, so an app without `morph` ships none of it.
function loadMorph() {
  loading ??= import("@/lib/morph").then(
    (module) => {
      morph = module
    },
    () => {
      loading = undefined
    },
  )
}

function closeMorph(link: MorphLink, from: MorphFrom) {
  const content = link.content ?? link.shown
  if (!morph || !content) return
  if (content.hasAttribute(ENDING_ATTRIBUTE)) morph.endMorph(content)
  else morph.morphOut(content, morph.resolveSource(from, content))
}

/**
 * The root's side of `morph`: loads it and shares it with the content. An uncontrolled dialog starts its exit as soon
 * as `onOpenChange` returns, so its close plays there; a close the next frame finds undone ends the morph in place. A
 * controlled one closes with `useMorphClose`.
 */
function useMorphRoot<Details extends OpenChangeDetails>(
  from: MorphFrom | undefined,
  onOpenChange: ((open: boolean, details: Details) => void) | undefined,
  controlled: boolean,
) {
  const linkRef = useRef<MorphLink>({ content: null, shown: null, open: false, closing: false })
  const morphing = Boolean(from)
  useEffect(() => {
    if (morphing) loadMorph()
  }, [morphing])
  const scope = useMemo(() => (from ? { linkRef, from } : null), [from])
  if (!from || controlled) return { scope, onOpenChange }
  const closeOnRequest = (open: boolean, details: Details) => {
    onOpenChange?.(open, details)
    const current = linkRef.current
    if (open || details.canceled || !current.open) return
    current.closing = true
    closeMorph(current, from)
    requestAnimationFrame(() => {
      const content = current.content
      if (!current.closing || !content?.hasAttribute(OPEN_ATTRIBUTE) || content.hasAttribute(ENDING_ATTRIBUTE)) return
      current.closing = false
      morph?.endMorph(content)
    })
  }
  return { scope, onOpenChange: closeOnRequest }
}

/**
 * Plays a controlled dialog's close as its `open` turns false, so a close it was asked for and refused plays nothing.
 * Call it in a component rendered before the dialog's root: the root starts its exit in its own effects.
 */
function useMorphClose({ linkRef, from }: MorphScope, open: boolean | undefined) {
  const openRef = useRef(open)
  // Spec: a component's insertion effects run before the next sibling's effects of every kind.
  useInsertionEffect(() => {
    const wasOpen = openRef.current
    openRef.current = open
    const current = linkRef.current
    if (!wasOpen || open !== false || !current.open) return
    current.closing = true
    closeMorph(current, from)
  }, [linkRef, from, open])
}

function assignRef(ref: Ref<HTMLElement> | undefined, element: HTMLElement | null) {
  if (typeof ref === "function") return ref(element)
  if (ref) ref.current = element
  return undefined
}

/** The content's side of `morph`: the scope from its root, and a ref that gives it the content and forwards it. */
function useMorphContent(forwarded: Ref<HTMLElement> | undefined) {
  const scope = useContext(MorphContext)
  const linkRef = scope?.linkRef
  const attach = useCallback(
    (element: HTMLElement | null) => {
      if (linkRef) linkRef.current.content = element
      return assignRef(forwarded, element)
    },
    [linkRef, forwarded],
  )
  return { scope, attach: scope ? attach : forwarded }
}

/**
 * Follows the open state the content really has: it grows out of its source as it opens, shrinks back as it closes
 * (before the root's effects start the exit, so the popup waits for it), and ends the morph when it leaves the page,
 * which shows the source again whatever way the popup went.
 */
function useMorphState({ linkRef, from }: MorphScope, open: boolean) {
  const opened = useEffectEvent(() => {
    const current = linkRef.current
    const content = current.content
    if (!morph || !content || !current.open) return
    current.shown = content
    morph.morphIn(content, morph.resolveSource(from, content))
  })
  const closed = useEffectEvent(() => {
    closeMorph(linkRef.current, from)
  })
  useLayoutEffect(
    () => () => {
      const current = linkRef.current
      if (current.shown) morph?.endMorph(current.shown)
      current.shown = null
      current.open = false
      current.closing = false
    },
    [linkRef],
  )
  useLayoutEffect(() => {
    const current = linkRef.current
    if (!open) {
      if (current.open && !current.closing) closed()
      current.open = false
      current.closing = false
      return
    }
    current.open = true
    current.closing = false
    // Spec: a child's layout effects run before its parent's refs and effects, which attach and place the content.
    queueMicrotask(opened)
  }, [linkRef, open])
}

export { MorphContext, useMorphClose, useMorphContent, useMorphRoot, useMorphState }
export type { MorphScope }
