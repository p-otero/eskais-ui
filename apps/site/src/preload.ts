import { single } from "./once"

const loadLanding = single(() => import("./landing/landing"))
const loadViewport = single(() => import("./debug/viewport"))
const loadNotFound = single(() => import("./not-found"))
// Perf: the docs resolve once the first page's own code has loaded too, so it shows in one reveal: a second suspension
// inside them held a guide back about 300 ms more (React's Suspense reveal throttle).
const loadDocs = single(async (first: string) => {
  const docs = await import("./docs/docs-routes")
  await Promise.allSettled(docs.pageModules(first))
  return docs
})

const pathOf = (route: string) => route.split("#")[0] ?? route
const isDocs = (path: string) => path === "/docs" || path.startsWith("/docs/")

/** The modules the page needs to show its first heading; a component's details and example aren't waited for. */
function routeModules(route: string): Promise<unknown> {
  const path = pathOf(route)
  if (path === "/") return loadLanding()
  if (path === "/debug/viewport") return loadViewport()
  if (!isDocs(path)) return loadNotFound()
  return loadDocs(path).then((docs) => Promise.allSettled(docs.pageModules(path)))
}

/** Starts loading the docs, and the guide or the item's details and example. Safe to call often. */
function preloadRoute(route: string) {
  const path = pathOf(route)
  void routeModules(path).catch(() => undefined)
  if (isDocs(path))
    void loadDocs(path).then(
      (docs) => docs.preloadPage(path),
      () => undefined,
    )
}

export { isDocs, loadDocs, loadLanding, loadNotFound, loadViewport, preloadRoute, routeModules }
