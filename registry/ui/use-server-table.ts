"use client"

import { useCallback, useEffect, useState } from "react"

import type { SortSpec } from "@/lib/page-source"

/**
 * True once `active` has held for `delay` ms within the same `episode` (a request's key): a load that finishes
 * sooner never says "Loading…", so the live region doesn't chatter.
 */
function useDelayedFlag(active: boolean, episode: string, delay = 400) {
  const [ready, setReady] = useState<string | null>(null)
  useEffect(() => {
    if (!active) return undefined
    const timer = setTimeout(() => {
      setReady(episode)
    }, delay)
    return () => {
      clearTimeout(timer)
    }
  }, [active, episode, delay])
  return active && ready === episode
}

// Spec: rootMargin reaches past the window only; scrollMargin reaches past the scroll area the list is in.
const reach: IntersectionObserverInit & { scrollMargin: string } = {
  rootMargin: "200px 0px",
  scrollMargin: "200px 0px",
}

/** A ref for an element at the end of a list: `onReach` runs whenever it scrolls into view. */
function useReachEnd(onReach: () => unknown, enabled: boolean) {
  return useCallback(
    (node: HTMLElement | null) => {
      if (!node || !enabled || typeof IntersectionObserver === "undefined") return undefined
      const observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void onReach()
      }, reach)
      observer.observe(node)
      return () => {
        observer.disconnect()
      }
    },
    [onReach, enabled],
  )
}

/** A sort of the loaded rows alone: it holds while the server's sort stays as it was when the person chose it. */
function useLoadedSort<Sort>(serverSort: readonly SortSpec[]) {
  const over = JSON.stringify(serverSort)
  const [loaded, setLoaded] = useState<{ readonly sort: Sort; readonly over: string } | null>(null)
  const choose = (sort: Sort | null) => {
    setLoaded(sort === null ? null : { sort, over })
  }
  return [loaded?.over === over ? loaded.sort : null, choose] as const
}

export { useDelayedFlag, useLoadedSort, useReachEnd }
