import { metaDescriptions } from "./content/meta-descriptions"
import { guides } from "./guides/meta"
import { componentPath, docsHome, guidePath } from "./paths"
import { componentItems, type RegistryItem } from "./registry"
import { landingDescription, notFoundRoute, siteName } from "./site"

type Route = {
  path: string
  title: string
  description: string
  noindex?: boolean
  /** The route search engines should index instead. */
  canonical?: string
}

const kinds: Record<string, string> = {
  "registry:ui": "React component",
  "registry:block": "React block",
  "registry:lib": "TypeScript module",
}

const componentTitle = (item: RegistryItem) =>
  `${item.title ?? item.name}: ${kinds[item.type] ?? "React"} · ${siteName}`

const guideRoutes: Route[] = guides.map((guide) => ({
  path: guidePath(guide.slug),
  title: `${guide.metaTitle} · ${siteName}`,
  description: guide.description,
}))

const routes: Route[] = [
  { path: "/", title: `${siteName}: agent-native React components`, description: landingDescription },
  ...guideRoutes,
  ...guideRoutes
    .filter((route) => route.path === docsHome)
    .map((route) => ({ ...route, path: "/docs", canonical: docsHome })),
  {
    path: "/docs/components",
    title: `All React components · ${siteName}`,
    description: `All ${String(componentItems.length)} React components and blocks of Eskais UI by category, from buttons and forms to AI agent boards, each with a live demo and its API.`,
  },
  ...componentItems.map((item) => ({
    path: componentPath(item.name),
    title: componentTitle(item),
    description: metaDescriptions[item.name] ?? item.description ?? "",
  })),
  {
    path: "/debug/viewport",
    title: `Viewport diagnostics · ${siteName}`,
    description: "What this browser reports about its viewport, for debugging dialogs on phones.",
    noindex: true,
  },
]

const indexableRoutes = routes.filter((route) => !route.noindex && route.canonical === undefined)

const notFound: Route = {
  path: notFoundRoute,
  title: `Page not found · ${siteName}`,
  description: "The page you asked for isn't part of the Eskais UI documentation.",
  noindex: true,
}

const findRoute = (path: string) => routes.find((route) => route.path === path) ?? notFound

export { findRoute, indexableRoutes, notFound, routes }
export type { Route }
