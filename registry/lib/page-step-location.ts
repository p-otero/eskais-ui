import { onPageChange } from "@/lib/page-step-changes"
import { pageTitle } from "@/lib/page-step-dom"
import type { StepPage } from "@/lib/page-step"

function pagePath() {
  return `${location.pathname}${location.search}${location.hash}`
}

function currentPage(): StepPage {
  return { path: pagePath(), title: pageTitle() }
}

function screenOf(path: string) {
  const { pathname, hash } = new URL(path, "http://page")
  const route = hash.startsWith("#/") ? hash.split("?")[0] : ""
  return `${pathname.replace(/(?<=.)\/$/, "")}${route ?? ""}`
}

/** Whether two paths are the same screen, whatever its filters, page or sort say in the query. */
function samePage(a: string, b: string) {
  return screenOf(a) === screenOf(b)
}

/**
 * Calls back when the address changes. An app's router writes the history without an event, so this listens to the
 * Navigation API, and where there is none to the page, which changes with its screen.
 */
function onNavigation(listener: () => void) {
  const navigation: unknown = Reflect.get(window, "navigation")
  const target = navigation instanceof EventTarget ? navigation : undefined
  target?.addEventListener("currententrychange", listener)
  const unwatch = target ? undefined : onPageChange(listener)
  window.addEventListener("popstate", listener)
  window.addEventListener("hashchange", listener)
  return () => {
    target?.removeEventListener("currententrychange", listener)
    unwatch?.()
    window.removeEventListener("popstate", listener)
    window.removeEventListener("hashchange", listener)
  }
}

export { currentPage, onNavigation, pagePath, samePage }
