"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useLayoutEffect, useState } from "react"

import { RouterKind, ValueType } from "../core/constants.ts"
import { splitPath, type RouterAdapter, type RouterLocation } from "../navigation/router.ts"

/** The part of Next's `useRouter()` the adapter uses. */
export type NextAppRouter = {
  push(href: string, options?: { scroll?: boolean }): void
  replace(href: string, options?: { scroll?: boolean }): void
}

export type NextRouterOptions = {
  /** Where the app is mounted, as `app/admin/[[...path]]` is at `/admin`. The resources' paths go below it. */
  base?: string
}

type NextAdapter = {
  router: RouterAdapter
  sync(router: NextAppRouter, pathname: string, search: string): void
}

function browserHistory() {
  return typeof window === ValueType.undefined ? undefined : window.history
}

function inside(base: string, pathname: string) {
  if (base === "" || !pathname.startsWith(base)) return pathname
  return pathname.slice(base.length) || "/"
}

function nextAdapter(initial: NextAppRouter, pathname: string, search: string, base: string): NextAdapter {
  let next = initial
  let location: RouterLocation = { pathname: inside(base, pathname), search, hash: "" }
  const listeners = new Set<() => void>()
  let pendingGuard: (() => Promise<boolean>) | undefined
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const move = (to: string, replace: boolean) => {
    const target = splitPath(to)
    const href = `${base}${to}`
    const history = browserHistory()
    if (target.pathname === location.pathname && history) {
      // Spec: Next.js (14.1 and later) keeps `usePathname` and `useSearchParams` in step with the History API, so a
      // change of the query alone (a view's filter, sort or page) skips the server round trip a router push makes.
      if (replace) history.replaceState(null, "", href)
      else history.pushState(null, "", href)
      location = target
      notify()
      return
    }
    if (replace) next.replace(href, { scroll: false })
    else next.push(href)
  }
  const router: RouterAdapter = {
    kind: RouterKind.next,
    location: () => location,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    navigate(to, options) {
      const replace = options?.replace === true
      if (pendingGuard) void pendingGuard().then((leave) => leave && move(to, replace))
      else move(to, replace)
    },
    href: (to) => `${base}${to}`,
    block(when, ask) {
      const guard = async () => (when() ? ask() : true)
      pendingGuard = guard
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (when()) event.preventDefault()
      }
      const target = typeof window === ValueType.undefined ? undefined : window
      target?.addEventListener("beforeunload", onBeforeUnload)
      return () => {
        if (pendingGuard === guard) pendingGuard = undefined
        target?.removeEventListener("beforeunload", onBeforeUnload)
      }
    },
  }
  return {
    router,
    sync(current, rawPath, query) {
      next = current
      const path = inside(base, rawPath)
      if (path === location.pathname && query === location.search) return
      location = { pathname: path, search: query, hash: "" }
      notify()
    },
  }
}

/**
 * The Next.js App Router as a `RouterAdapter`: the location from `usePathname` and `useSearchParams` (the server and
 * the first client render agree), a new path through `useRouter().push`, a new query alone through the History API.
 * Render it in a dynamic layout (one that reads cookies, headers or `connection()`), not under `<Suspense>`: a stream
 * that starts before the page's `notFound()` answers 200.
 */
export function useNextRouter(options: NextRouterOptions = {}): RouterAdapter {
  const base = (options.base ?? "").replace(/\/+$/u, "")
  const pathname = usePathname()
  const params = useSearchParams()
  const next = useRouter()
  const query = params.toString()
  const search = query === "" ? "" : `?${query}`
  const [adapter] = useState(() => nextAdapter(next, pathname, search, base))
  useLayoutEffect(() => adapter.sync(next, pathname, search), [adapter, next, pathname, search])
  return adapter.router
}
