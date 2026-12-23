"use client"

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react"

import type { Decision } from "../../core/decision.ts"
import { isMessageRef, type Text } from "../../i18n/locale.ts"
import { defineNav, type Nav, type NavItem, type NavSnapshot, type TrailEntry } from "../../navigation/nav.ts"
import type { RouterAdapter, RouterLocation } from "../../navigation/router.ts"
import { useDataLayer, useOptionalDataLayer, useScopeWords } from "../data-layer.tsx"

export type NavState = NavSnapshot & {
  /** The router the nav follows: its own, else the `DataLayer`'s. */
  router: RouterAdapter
  location: RouterLocation
  current: NavItem | undefined
  trail: readonly TrailEntry[]
  items: readonly NavItem[]
  /** Goes to the page when `checkNavigate` allows it; otherwise stays and returns the refusal. */
  navigate(id: string): Decision
}

const scopeOf = (label: Text | undefined) => (isMessageRef(label) ? label.source?.scope : undefined)

const wordScopes = <Route>(nav: Nav<Route>) =>
  [
    ...nav.groups().map((group) => scopeOf(group.label)),
    ...nav.items().flatMap((item) => [scopeOf(item.label), item.resource?.["~catalog"].scope]),
  ].filter((scope) => scope !== undefined)

/**
 * Attaches the nav while mounted, with the `DataLayer`'s session, and its router when its options have none: a manifest
 * shared with server code needs no `useRoutedNav`.
 */
export function useNav<Route>(nav: Nav<Route>): NavState {
  const layer = useOptionalDataLayer()
  const router = nav.options.router ?? layer?.router ?? nav.router
  const session = layer?.session
  useScopeWords(layer, layer?.locale?.scopes === undefined ? [] : wordScopes(nav))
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
    navigate,
  }
}

export type UseDocumentTitleOptions = {
  /** Default true. */
  enabled?: boolean
}

/** Sets `document.title` to the page's title in the `DataLayer`'s language. */
export function useDocumentTitle<Route>(
  nav: Nav<Route>,
  pathname: string,
  { enabled = true }: UseDocumentTitleOptions = {},
): void {
  const { locale } = useDataLayer()
  useEffect(() => {
    if (!enabled) return
    const title = nav.documentTitle(pathname, locale)
    if (title !== undefined) document.title = title
  }, [nav, pathname, enabled, locale])
}

/** For a `defineNav` without a `router`, as one shared with server code: binds it to the `DataLayer`'s router. */
export function useRoutedNav<Route>(nav: Nav<Route>): Nav<Route> {
  const { router } = useDataLayer()
  return useMemo(
    () => (router === undefined || router === nav.router ? nav : defineNav({ ...nav.options, router })),
    [nav, router],
  )
}
