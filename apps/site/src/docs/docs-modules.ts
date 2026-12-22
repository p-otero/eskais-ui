import type { ComponentType } from "react"
import itemDetails from "virtual:item-details"

import { once, single } from "../once"
import { componentsIndexPath } from "../paths"

type Module = { default: ComponentType }

const exampleModules = import.meta.glob<Module>("../examples/*.tsx")
const guideModules = import.meta.glob<Module>("../guides/*.tsx")

const loadExample = once((name) => exampleModules[`../examples/${name}.tsx`]?.())
const loadGuide = once((slug) => guideModules[`../guides/${slug}.tsx`]?.())
const loadDetails = once((name) => itemDetails[name]?.().then((module) => module.default))
const loadItemPage = single(() => import("./item-page"))
const loadComponentsIndex = single(() => import("./components-index"))

const componentOf = (path: string) => /^\/docs\/components\/([a-z0-9-]+)$/.exec(path)?.[1]

function guideOf(path: string) {
  if (path.startsWith("/docs/components")) return undefined
  return path === "/docs" ? "installation" : path.slice("/docs/".length)
}

/** What the page waits for before its first heading shows. */
function pageModules(path: string): (Promise<unknown> | undefined)[] {
  const guide = guideOf(path)
  return [
    guide === undefined ? undefined : loadGuide(guide),
    componentOf(path) ? loadItemPage() : undefined,
    path === componentsIndexPath ? loadComponentsIndex() : undefined,
  ]
}

/** Starts loading everything the page shows. */
function preloadPage(path: string) {
  void Promise.allSettled(pageModules(path))
  const component = componentOf(path)
  if (component) void Promise.allSettled([loadDetails(component), loadExample(component)])
}

export {
  componentOf,
  guideOf,
  loadComponentsIndex,
  loadDetails,
  loadExample,
  loadGuide,
  loadItemPage,
  pageModules,
  preloadPage,
}
