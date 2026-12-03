"use client"

import { useCallback, useEffect, useSyncExternalStore } from "react"

import type { Nav, NavItem, NavSnapshot, TrailEntry } from "../nav.ts"
import type { RouterLocation } from "../router.ts"

export type NavState = {
  location: RouterLocation
  current: NavItem | undefined
  trail: readonly TrailEntry[]
  items: readonly NavItem[]
  snapshot: NavSnapshot
  navigate(id: string): void
}

/** The manifest as the router stands: the current item, the trail, what the session sees, favourites and recents. */
export function useNav<Route>(nav: Nav<Route>): NavState {
  const location = useSyncExternalStore(nav.router.subscribe, nav.router.location, nav.router.location)
  const snapshot = useSyncExternalStore(nav.subscribe, nav.getSnapshot, nav.getSnapshot)
  useEffect(() => nav.attach(), [nav])
  const navigate = useCallback((id: string) => nav.navigate(id), [nav])
  return {
    location,
    current: nav.current(location.pathname),
    trail: nav.trail(location.pathname),
    items: nav.visibleItems(),
    snapshot,
    navigate,
  }
}

/** Keeps `document.title` on the manifest's title for the current page. */
export function useDocumentTitle<Route>(nav: Nav<Route>, pathname: string) {
  useEffect(() => {
    const title = nav.documentTitle(pathname)
    if (title !== undefined) document.title = title
  }, [nav, pathname])
}
