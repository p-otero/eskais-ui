"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useLayoutEffect, useState } from "react"

import { RouterKind, ValueType } from "../core/constants.ts"
import { splitPath, type RouterAdapter, type RouterLocation } from "../navigation/router.ts"
import { TenantLocation, type Tenant } from "../tenant/tenant.ts"

export type NextAppRouter = {
  push(href: string, options?: { scroll?: boolean }): void
  replace(href: string, options?: { scroll?: boolean }): void
}

/** The tenant model's parts the router reads. */
export type NextRouterTenant = Pick<Tenant, "location" | "fromUrl" | "within" | "href" | "landing">

export type NextRouterOptions = {
  /** Where the app is mounted: `/admin` for `app/admin/[[...path]]`. */
  base?: string
  /**
   * The app's `defineTenant(…)`. With `TenantLocation.path` the router reads the tenant from the pathname
   * (`/admin/t/acme/orders`): its paths are inside the tenant (`/orders`), its links and navigations keep the segment,
   * and a switch changes only the segment. Other locations leave the router as it is without one.
   */
  tenant?: NextRouterTenant | undefined
}

type NextAdapter = {
  router: RouterAdapter
  sync(router: NextAppRouter, pathname: string, search: string): void
}

type Place = { path: string; tenant: string | undefined; raw: string }

function browserHistory() {
  return typeof window === ValueType.undefined ? undefined : window.history
}

function inside(base: string, pathname: string) {
  if (base === "" || !pathname.startsWith(base)) return pathname
  return pathname.slice(base.length) || "/"
}

function placeOf(base: string, tenant: NextRouterTenant | undefined, pathname: string): Place {
  const raw = inside(base, pathname)
  const id = tenant?.fromUrl(raw)
  return { raw, tenant: id, path: id === undefined || !tenant ? raw : tenant.within(raw) }
}

function nextAdapter(
  initial: NextAppRouter,
  pathname: string,
  search: string,
  base: string,
  tenant: NextRouterTenant | undefined,
): NextAdapter {
  let next = initial
  let place = placeOf(base, tenant, pathname)
  let location: RouterLocation = { pathname: place.path, search, hash: "" }
  const listeners = new Set<() => void>()
  let pendingGuard: (() => Promise<boolean>) | undefined
  const notify = () => {
    for (const listener of listeners) listener()
  }
  const href = (to: string) => `${base}${place.tenant === undefined || !tenant ? to : tenant.href(to, place.tenant)}`
  const push = (url: string, replace: boolean) => {
    if (replace) next.replace(url, { scroll: false })
    else next.push(url)
  }
  const move = (to: string, replace: boolean) => {
    const target = splitPath(to)
    const url = href(to)
    const history = browserHistory()
    if (target.pathname === location.pathname && history) {
      // Spec: Next.js (14.1 and later) keeps `usePathname` and `useSearchParams` in step with the History API, so a
      // change of the query alone (a view's filter, sort or page) skips the server round trip a router push makes.
      if (replace) history.replaceState(null, "", url)
      else history.pushState(null, "", url)
      location = target
      notify()
      return
    }
    push(url, replace)
  }
  const guarded = (run: () => void) => {
    if (pendingGuard) void pendingGuard().then((leave) => leave && run())
    else run()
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
      guarded(() => move(to, options?.replace === true))
    },
    href,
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
    switchTenant: tenant
      ? (id) => {
          guarded(() => push(`${base}${tenant.landing(`${place.raw}${location.search}`, id)}`, false))
        }
      : undefined,
  }
  return {
    router,
    sync(current, rawPath, query) {
      next = current
      const now = placeOf(base, tenant, rawPath)
      if (now.raw === place.raw && query === location.search) return
      place = now
      location = { pathname: now.path, search: query, hash: "" }
      notify()
    },
  }
}

/**
 * A change of the query alone goes through the History API, without a server round trip. Render it in a dynamic
 * layout (one that reads cookies, headers or `connection()`), not under `<Suspense>`: a stream that starts before the
 * page's `notFound()` answers 200.
 */
export function useNextRouter(options: NextRouterOptions = {}): RouterAdapter {
  const base = (options.base ?? "").replace(/\/+$/u, "")
  const tenant = options.tenant?.location.kind === TenantLocation.path ? options.tenant : undefined
  const pathname = usePathname()
  const params = useSearchParams()
  const next = useRouter()
  const query = params.toString()
  const search = query === "" ? "" : `?${query}`
  const [adapter] = useState(() => nextAdapter(next, pathname, search, base, tenant))
  useLayoutEffect(() => adapter.sync(next, pathname, search), [adapter, next, pathname, search])
  return adapter.router
}
