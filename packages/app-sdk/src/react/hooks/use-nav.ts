"use client"

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"

import type { Allowed } from "../../core/refusal.ts"
import type { Nav, NavItem, NavSnapshot, TrailEntry } from "../../navigation/nav.ts"
import type { RouterLocation } from "../../navigation/router.ts"
import { useDataLayer } from "../data-layer.tsx"

export type NavState = NavSnapshot & {
  location: RouterLocation
  current: NavItem | undefined
  trail: readonly TrailEntry[]
  items: readonly NavItem[]
  /** @deprecated Read the fields beside it. */
  snapshot: NavSnapshot
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(id: string): Allowed
}

export function useNav<Route>(nav: Nav<Route>): NavState {
  const location = useSyncExternalStore(nav.router.subscribe, nav.router.location, nav.router.location)
  const snapshot = useSyncExternalStore(nav.subscribe, nav.getSnapshot, nav.getSnapshot)
  useEffect(() => nav.attach(), [nav])
  const navigate = useCallback((id: string) => nav.navigate(id), [nav])
  return {
    ...snapshot,
    location,
    current: nav.current(location.pathname),
    trail: nav.trail(location.pathname),
    items: nav.visibleItems(),
    snapshot,
    navigate,
  }
}

export function useDocumentTitle<Route>(nav: Nav<Route>, pathname: string, enabled = true) {
  const { i18n } = useDataLayer()
  useEffect(() => {
    if (!enabled) return
    const title = nav.documentTitle(pathname, i18n)
    if (title !== undefined) document.title = title
  }, [nav, pathname, enabled, i18n])
}

/** For a `defineNav` without a `router`, as one shared with server code: binds it to the `DataLayer`'s router. */
export function useRoutedNav<Route>(nav: Nav<Route>): Nav<Route> {
  const { router } = useDataLayer()
  return useMemo(() => (router === undefined || router === nav.router ? nav : nav.withRouter(router)), [nav, router])
}
