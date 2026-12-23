import { preloadRoute } from "./preload"
import { hrefFor } from "./site"

function routeFromPathname(pathname: string) {
  return pathname.replace(/index\.html$/, "").replace(/\/+$/, "") || "/"
}

let started: string | undefined

/** The route the server rendered: the current one until the reader moves, whatever the address says (404.html). */
function startAt(route: string) {
  started = route
}

const currentRoute = () => started ?? routeFromPathname(location.pathname)

const listeners = new Set<() => void>()

function notify() {
  started = undefined
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("popstate", notify)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("popstate", notify)
  }
}

let committed: string | undefined
let pendingScroll: { hash: string | undefined } | undefined
const committedListeners = new Set<() => void>()

function scrollTo(hash: string | undefined) {
  if (hash) document.getElementById(hash)?.scrollIntoView()
  else window.scrollTo({ top: 0 })
}

function scrollAfterCommit(hash: string | undefined) {
  if (committed === currentRoute()) requestAnimationFrame(() => scrollTo(hash))
  else pendingScroll = { hash }
}

/** The shell shows `route`: scrolls as the navigation asked, once the page is there. */
function commitRoute(route: string) {
  committed = route
  if (route !== currentRoute()) return
  const scroll = pendingScroll
  pendingScroll = undefined
  if (scroll) scrollTo(scroll.hash)
  for (const listener of committedListeners) listener()
}

/** Resolves once the shell shows the page at the address: a navigation keeps the last page until the next is ready. */
function routeCommitted(): Promise<void> {
  if (committed === currentRoute()) return Promise.resolve()
  return new Promise((resolve) => {
    const check = () => {
      if (committed !== currentRoute()) return
      committedListeners.delete(check)
      resolve()
    }
    committedListeners.add(check)
  })
}

function navigate(route: string) {
  history.pushState(null, "", hrefFor(route))
  notify()
  scrollAfterCommit(route.split("#")[1])
}

function replaceNavigate(route: string) {
  history.replaceState(null, "", hrefFor(route))
  notify()
  scrollAfterCommit(undefined)
}

/** Routes on the client on a mouse press, a click or Enter, and preloads the route's code on intent. */
function linkTo(route: string) {
  return {
    href: hrefFor(route),
    onNavigate: () => navigate(route),
    onIntent: () => preloadRoute(route),
  }
}

/** Like linkTo, and also offers agents a `follow` action; only for the few links an agent should follow. */
function followTo(route: string) {
  return { href: hrefFor(route), onFollow: () => navigate(route), onIntent: () => preloadRoute(route) }
}

export {
  commitRoute,
  currentRoute,
  followTo,
  hrefFor,
  linkTo,
  navigate,
  replaceNavigate,
  routeCommitted,
  routeFromPathname,
  startAt,
  subscribe,
}
