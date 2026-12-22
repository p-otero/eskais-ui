import { createElement, Suspense, use } from "react"

import { Spinner } from "@/components/ui/spinner"

import { guides } from "../guides/meta"
import { findItem } from "../registry"
import { componentsIndexPath, docsHome } from "../paths"
import { NotFound } from "../not-found"
import {
  componentOf,
  guideOf,
  loadComponentsIndex,
  loadGuide,
  loadItemPage,
  pageModules,
  preloadPage,
} from "./docs-modules"
import { SiteDocsLayout, SiteDocsPager } from "./docs-layout"

const guideSlugs = new Set(guides.map((guide) => guide.slug))

function Guide({ slug }: { slug: string }) {
  const module = loadGuide(slug)
  return module ? createElement(use(module).default) : <NotFound inline />
}

function Loading() {
  return (
    <div data-site-pending="" className="flex justify-center py-section">
      <Spinner label="Loading page" />
    </div>
  )
}

function DocsPage({ route }: { route: string }) {
  if (route === componentsIndexPath) return createElement(use(loadComponentsIndex()).ComponentsIndex)
  const component = componentOf(route)
  if (component) {
    const item = findItem(component)
    if (!item) return <NotFound inline />
    return createElement(use(loadItemPage()).ItemPage, { key: item.name, item })
  }
  const slug = guideOf(route)
  return slug !== undefined && guideSlugs.has(slug) ? <Guide slug={slug} /> : <NotFound inline />
}

function DocsRoutes({ route }: { route: string }) {
  const layoutRoute = route === "/docs" ? docsHome : route
  return (
    <SiteDocsLayout route={layoutRoute}>
      <Suspense fallback={<Loading />}>
        <DocsPage route={route} />
        <SiteDocsPager route={layoutRoute} />
      </Suspense>
    </SiteDocsLayout>
  )
}

export { DocsRoutes, pageModules, preloadPage }
