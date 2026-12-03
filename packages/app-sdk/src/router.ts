import { RouterKind, ValueType } from "./constants.ts"
import { isFunction } from "./guards.ts"

export type RouterLocation = { pathname: string; search: string; hash: string }

export type NavigateOptions = { replace?: boolean | undefined }

/** The router the app already has, behind one small interface: where we are, go somewhere, and what a link is. */
export interface RouterAdapter {
  kind: RouterKind
  /** The current location; the same object until it changes, so it can feed `useSyncExternalStore`. */
  location(): RouterLocation
  subscribe(listener: () => void): () => void
  /** `to` is a path with an optional query: `/customers/7?tab=orders`. */
  navigate(to: string, options?: NavigateOptions): void
  href(to: string): string
  /** Asks before leaving while `when()` holds (unsaved changes); `ask` resolves to true to leave. */
  block?(when: () => boolean, ask: () => Promise<boolean>): () => void
}

/** Splits `/customers/7?tab=orders#top` into its parts; the search keeps its `?`, the hash its `#`. */
export function splitPath(path: string): RouterLocation {
  const hashAt = path.indexOf("#")
  const beforeHash = hashAt === -1 ? path : path.slice(0, hashAt)
  const hash = hashAt === -1 ? "" : path.slice(hashAt)
  const queryAt = beforeHash.indexOf("?")
  const pathname = (queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)) || "/"
  const search = queryAt === -1 ? "" : beforeHash.slice(queryAt)
  return { pathname: pathname.startsWith("/") ? pathname : `/${pathname}`, search: search === "?" ? "" : search, hash }
}

export function joinPath(location: { pathname: string; search: string }) {
  return `${location.pathname}${location.search}`
}

function cachedLocation(read: () => string) {
  let last = ""
  let value: RouterLocation = splitPath("/")
  return () => {
    const current = read()
    if (current !== last) {
      last = current
      value = splitPath(current)
    }
    return value
  }
}

type BrowserWindow = {
  location: Location
  history: History
  addEventListener: Window["addEventListener"]
  removeEventListener: Window["removeEventListener"]
}

function browserWindow(): BrowserWindow | undefined {
  return typeof window === ValueType.undefined ? undefined : window
}

function listeners() {
  const set = new Set<() => void>()
  return {
    add(listener: () => void) {
      set.add(listener)
      return () => {
        set.delete(listener)
      }
    },
    notify() {
      for (const listener of set) listener()
    },
    get size() {
      return set.size
    },
  }
}

function beforeUnloadBlock(target: BrowserWindow | undefined, when: () => boolean) {
  if (!target) return () => {}
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!when()) return
    event.preventDefault()
  }
  target.addEventListener("beforeunload", onBeforeUnload)
  return () => target.removeEventListener("beforeunload", onBeforeUnload)
}

export type HashRouterOptions = {
  /** What comes before the path in the fragment. Default `"#"`, so `#/customers/7`. */
  prefix?: string
  window?: BrowserWindow
}

/**
 * Routes in the fragment (`/#/customers/7`): no server configuration, reload and links work, but the server never
 * sees the route (no server rendering) and it clashes with OAuth's implicit flow.
 */
export function hashRouter(options: HashRouterOptions = {}): RouterAdapter {
  const prefix = options.prefix ?? "#"
  const target = options.window ?? browserWindow()
  const read = () => {
    const hash = target?.location.hash ?? ""
    return hash.startsWith(prefix) ? hash.slice(prefix.length) || "/" : "/"
  }
  const location = cachedLocation(read)
  const own = listeners()
  const onChange = () => own.notify()
  let pendingGuard: (() => Promise<boolean>) | undefined
  return {
    kind: RouterKind.hash,
    location,
    subscribe(listener) {
      if (own.size === 0) target?.addEventListener("hashchange", onChange)
      const remove = own.add(listener)
      return () => {
        remove()
        if (own.size === 0) target?.removeEventListener("hashchange", onChange)
      }
    },
    navigate(to, navigateOptions) {
      if (!target) return
      const go = () => {
        const url = `${target.location.pathname}${target.location.search}${prefix}${to}`
        if (navigateOptions?.replace === true) target.history.replaceState(target.history.state, "", url)
        else target.history.pushState(null, "", url)
        own.notify()
      }
      if (pendingGuard) void pendingGuard().then((leave) => leave && go())
      else go()
    },
    href: (to) => `${prefix}${to}`,
    block(when, ask) {
      const guard = async () => (when() ? ask() : true)
      pendingGuard = guard
      const unload = beforeUnloadBlock(target, when)
      return () => {
        if (pendingGuard === guard) pendingGuard = undefined
        unload()
      }
    },
  }
}

export type HistoryRouterOptions = {
  /** Where the app lives, like `/admin`: paths are relative to it. */
  base?: string
  window?: BrowserWindow
}

/**
 * Clean URLs with `pushState` and no library. The server must answer every path with `index.html` (an SPA rewrite),
 * or a reload of `/customers/7` is a 404.
 */
export function historyRouter(options: HistoryRouterOptions = {}): RouterAdapter {
  const base = (options.base ?? "").replace(/\/$/u, "")
  const target = options.window ?? browserWindow()
  const read = () => {
    if (!target) return "/"
    const path = target.location.pathname
    const inside = base !== "" && path.startsWith(base) ? path.slice(base.length) || "/" : path
    return `${inside}${target.location.search}`
  }
  const location = cachedLocation(read)
  const own = listeners()
  const onChange = () => own.notify()
  let pendingGuard: (() => Promise<boolean>) | undefined
  return {
    kind: RouterKind.history,
    location,
    subscribe(listener) {
      if (own.size === 0) target?.addEventListener("popstate", onChange)
      const remove = own.add(listener)
      return () => {
        remove()
        if (own.size === 0) target?.removeEventListener("popstate", onChange)
      }
    },
    navigate(to, navigateOptions) {
      if (!target) return
      const go = () => {
        if (navigateOptions?.replace === true) target.history.replaceState(target.history.state, "", `${base}${to}`)
        else target.history.pushState(null, "", `${base}${to}`)
        own.notify()
      }
      if (pendingGuard) void pendingGuard().then((leave) => leave && go())
      else go()
    },
    href: (to) => `${base}${to}`,
    block(when, ask) {
      const guard = async () => (when() ? ask() : true)
      pendingGuard = guard
      const unload = beforeUnloadBlock(target, when)
      return () => {
        if (pendingGuard === guard) pendingGuard = undefined
        unload()
      }
    },
  }
}

export type MemoryRouter = RouterAdapter & {
  /** Every path navigated to, oldest first. */
  readonly entries: readonly string[]
}

/** A router in memory, for tests, server rendering and previews. */
export function memoryRouter(initial = "/"): MemoryRouter {
  const entries: string[] = [initial]
  const location = cachedLocation(() => entries.at(-1) ?? "/")
  const own = listeners()
  let pendingGuard: (() => Promise<boolean>) | undefined
  return {
    kind: RouterKind.memory,
    entries,
    location,
    subscribe: (listener) => own.add(listener),
    navigate(to, options) {
      const go = () => {
        if (options?.replace === true) entries[entries.length - 1] = to
        else entries.push(to)
        own.notify()
      }
      if (pendingGuard) void pendingGuard().then((leave) => leave && go())
      else go()
    },
    href: (to) => to,
    block(when, ask) {
      const guard = async () => (when() ? ask() : true)
      pendingGuard = guard
      return () => {
        if (pendingGuard === guard) pendingGuard = undefined
      }
    },
  }
}

/** The parts of a TanStack Router instance the adapter uses. */
export type TanstackRouterLike = {
  history: {
    location: { pathname: string; search: string; hash: string }
    subscribe(listener: () => void): () => void
    push(path: string): void
    replace(path: string): void
    createHref(path: string): string
    block?(blocker: {
      blockerFn: () => boolean | Promise<boolean>
      enableBeforeUnload?: boolean | (() => boolean)
    }): () => void
  }
  navigate?(options: { href: string; replace?: boolean }): Promise<void> | void
}

// Workaround: TanStack's hash history (1.170) appends the page's real query to the route's, so `#/x?a=1` under
// `/?demo=y` reads `?a=1?demo=y`; the route's own query is what comes before the page's.
function ownSearch(search: string) {
  const page = typeof window === ValueType.undefined ? "" : window.location.search
  if (page === "" || search === page || !search.endsWith(page)) return search
  return search.slice(0, -page.length)
}

/**
 * TanStack Router as a `RouterAdapter`. Pass the router, or a function that returns it when the router is created
 * after the navigation manifest (its route tree comes from `nav.routes()`).
 */
export function tanstackRouter(router: TanstackRouterLike | (() => TanstackRouterLike)): RouterAdapter {
  const get = isFunction(router) ? router : () => router
  const location = cachedLocation(() => {
    const current = get().history.location
    return `${current.pathname}${ownSearch(current.search)}${current.hash}`
  })
  return {
    kind: RouterKind.tanstack,
    location,
    subscribe: (listener) => get().history.subscribe(listener),
    navigate(to, options) {
      const instance = get()
      const replace = options?.replace === true
      if (instance.navigate) void instance.navigate({ href: to, replace })
      else if (replace) instance.history.replace(to)
      else instance.history.push(to)
    },
    href: (to) => get().history.createHref(to),
    block(when, ask) {
      const history = get().history
      if (!history.block) return () => {}
      return history.block({ blockerFn: async () => (when() ? !(await ask()) : false), enableBeforeUnload: when })
    },
  }
}
