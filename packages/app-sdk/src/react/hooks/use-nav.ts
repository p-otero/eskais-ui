"use client"

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"

import { isBoolean } from "../../core/guards.ts"
import type { Allowed } from "../../core/refusal.ts"
import { defineNav, type Nav, type NavItem, type NavSnapshot, type TrailEntry } from "../../navigation/nav.ts"
import type { RouterAdapter, RouterLocation } from "../../navigation/router.ts"
import { useDataLayer, useOptionalDataLayer } from "../data-layer.tsx"

export type NavState = NavSnapshot & {
  /** The router the nav follows: its own, else the `DataLayer`'s. */
  router: RouterAdapter
  location: RouterLocation
  current: NavItem | undefined
  trail: readonly TrailEntry[]
  items: readonly NavItem[]
  /** @deprecated Read the fields beside it. */
  snapshot: NavSnapshot
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(id: string): Allowed
}

/**
 * Attaches the nav while mounted, with the `DataLayer`'s router and session when its options have none: a manifest
 * shared with server code needs no `useRoutedNav`.
 */
export function useNav<Route>(nav: Nav<Route>): NavState {
  const layer = useOptionalDataLayer()
  const router = nav.options.router ?? layer?.router ?? nav.router
  const session = nav.options.session ?? layer?.session
  const location = useSyncExternalStore(router.subscribe, router.location, router.location)
  const snapshot = useSyncExternalStore(nav.subscribe, nav.getSnapshot, nav.getSnapshot)
  useEffect(() => nav.attach({ router, session }), [nav, router, session])
  const navigate = useCallback((id: string) => nav.navigate(id), [nav])
  return {
    ...snapshot,
    router,
    location,
    current: nav.current(location.pathname),
    trail: nav.trail(location.pathname),
    items: nav.visibleItems({ session }),
    snapshot,
    navigate,
  }
}

export type UseDocumentTitleOptions = {
  /** Default true. */
  enabled?: boolean
}

/** Sets `document.title` to the page's title in the `DataLayer`'s language. */
export function useDocumentTitle<Route>(nav: Nav<Route>, pathname: string, options?: UseDocumentTitleOptions): void
/** @deprecated Pass `{ enabled }`. */
export function useDocumentTitle<Route>(nav: Nav<Route>, pathname: string, enabled: boolean): void
export function useDocumentTitle<Route>(
  nav: Nav<Route>,
  pathname: string,
  options: UseDocumentTitleOptions | boolean = {},
): void {
  const { i18n } = useDataLayer()
  const enabled = isBoolean(options) ? options : (options.enabled ?? true)
  useEffect(() => {
    if (!enabled) return
    const title = nav.documentTitle(pathname, i18n)
    if (title !== undefined) document.title = title
  }, [nav, pathname, enabled, i18n])
}

/** For a `defineNav` without a `router`, as one shared with server code: binds it to the `DataLayer`'s router. */
export function useRoutedNav<Route>(nav: Nav<Route>): Nav<Route> {
  const { router } = useDataLayer()
  return useMemo(
    () => (router === undefined || router === nav.router ? nav : defineNav({ ...nav.options, router })),
    [nav, router],
  )
}
