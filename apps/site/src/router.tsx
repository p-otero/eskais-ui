import { useSyncExternalStore } from "react"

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

function useRoute() {
  return useSyncExternalStore(subscribe, currentRoute, currentRoute)
}

function navigate(route: string) {
  const hash = route.split("#")[1]
  history.pushState(null, "", hrefFor(route))
  notify()
  if (hash) requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView())
  else window.scrollTo({ top: 0 })
}

function replaceNavigate(route: string) {
  history.replaceState(null, "", hrefFor(route))
  notify()
  window.scrollTo({ top: 0 })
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

export { followTo, hrefFor, linkTo, navigate, replaceNavigate, routeFromPathname, startAt, subscribe, useRoute }
