"use client"

import { createContext, use, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"

import type { UrlParamAdapter } from "@/lib/url-param"

// Spec: a smooth scroll with nothing to scroll never fires scrollend.
const jumpLockMs = 1000

const topOf = (id: string) => document.getElementById(id)?.getBoundingClientRect().top

/**
 * The section being read among `ids` (newline-separated, in page order): the first one across a band just below the
 * sticky bars (the sections' `scroll-margin-top`), else the one above it. `pin` holds a section someone went to until
 * the scroll lands, so the sections it passes don't flash, and until the page moves after that: a
 * short last section stays marked though it never reaches the band.
 */
function useObservedSection(ids: string, onChange: (id: string) => void) {
  const [observed, setObserved] = useState<string>()
  const locked = useRef(false)
  // Spec: the crossings a jump caused can arrive after it ends (an instant jump, with reduced motion, ends before the
  // observer reports), so they count only once the page has moved away from where the pinned section landed.
  const landed = useRef<{ id: string; top: number } | null>(null)
  const stopPin = useRef<(() => void) | null>(null)
  const last = useRef<string | undefined>(undefined)
  const changed = useEffectEvent(onChange)
  useEffect(() => {
    const order = ids ? ids.split("\n") : []
    const elements = order.map((id) => document.getElementById(id)).filter((element) => element !== null)
    if (elements.length === 0 || typeof IntersectionObserver === "undefined") return
    const visible = new Set<string>()
    const line = Number.parseFloat(getComputedStyle(elements[0]!).scrollMarginTop) || 0
    const band = Math.max(line + 1, innerHeight * 0.3)
    const update = () => {
      if (locked.current) return
      const held = landed.current
      if (held !== null) {
        const top = topOf(held.id)
        if (top !== undefined && Math.abs(top - held.top) < 1) return
        landed.current = null
      }
      const above = elements.findLast((element) => element.getBoundingClientRect().top < line)
      const next = order.find((id) => visible.has(id)) ?? above?.id ?? order[0]
      if (next === undefined) return
      if (next === last.current) return
      last.current = next
      setObserved(next)
      changed(next)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        update()
      },
      { rootMargin: `-${String(line)}px 0px -${String(Math.max(0, innerHeight - band))}px 0px` },
    )
    for (const element of elements) observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ids])
  useEffect(() => () => stopPin.current?.(), [])
  return {
    observed,
    pin: (id: string) => {
      // Spec: an earlier jump's timer would otherwise release this one mid-jump.
      stopPin.current?.()
      locked.current = true
      landed.current = null
      last.current = id
      setObserved(id)
      const ends = ["scrollend", "wheel", "touchstart", "keydown"] as const
      const stop = () => {
        clearTimeout(timer)
        for (const type of ends) removeEventListener(type, release, true)
        stopPin.current = null
      }
      const release = () => {
        stop()
        locked.current = false
        const top = topOf(id)
        landed.current = top === undefined ? null : { id, top }
      }
      const releaseWhenStill = (from: number | undefined) => {
        const top = topOf(id)
        if (top === from) release()
        else timer = setTimeout(releaseWhenStill, jumpLockMs, top)
      }
      let timer = setTimeout(releaseWhenStill, jumpLockMs, topOf(id))
      for (const type of ends) addEventListener(type, release, { capture: true, passive: true })
      stopPin.current = stop
    },
  }
}

/**
 * Calls `jump` with the URL's section on mount and whenever the URL changes to another one, like Back or a deep
 * link. Returns `write`, which records a section in the URL without jumping to it again.
 */
function useUrlSection(url: UrlParamAdapter | undefined, jump: (id: string) => void) {
  const last = useRef<string | null>(null)
  const onUrl = useEffectEvent(() => {
    const id = url?.read() ?? null
    if (id === null || id === last.current) return
    last.current = id
    jump(id)
  })
  useEffect(() => {
    if (!url) return
    onUrl()
    return url.subscribe(onUrl)
  }, [url])
  return (id: string) => {
    last.current = id
    url?.write(id)
  }
}

const interactions = ["pointerdown", "keydown", "wheel", "touchstart", "scroll", "focusin"] as const

type PendingSection = {
  /** Runs `arrive` once the section `id` mounts, unless the person takes over the page first. */
  wait: (id: string, arrive: (id: string) => void) => void
  mounted: (id: string) => void
  cancel: () => void
  /** Listens for the person taking over while the page is mounted; returns the cleanup. */
  listen: () => () => void
}

function createPendingSection(): PendingSection {
  let waiting: { id: string; arrive: (id: string) => void } | null = null
  const cancel = () => {
    waiting = null
  }
  return {
    wait(id, arrive) {
      waiting = { id, arrive }
    },
    mounted(id) {
      if (waiting?.id !== id) return
      const { arrive } = waiting
      waiting = null
      arrive(id)
    },
    cancel,
    listen() {
      for (const type of interactions) addEventListener(type, cancel, { capture: true, passive: true })
      return () => {
        for (const type of interactions) removeEventListener(type, cancel, true)
      }
    },
  }
}

const PendingSectionContext = createContext<PendingSection | null>(null)

function usePendingSection() {
  const [pending] = useState(createPendingSection)
  useEffect(() => pending.listen(), [pending])
  return pending
}

/** Tells the page a section has mounted, so a URL that named it before it rendered can still go to it. */
function useSectionMounted(id: string) {
  const pending = use(PendingSectionContext)
  useLayoutEffect(() => pending?.mounted(id), [pending, id])
}

export { PendingSectionContext, useObservedSection, usePendingSection, useSectionMounted, useUrlSection }
