import { catalogCounts, catalogSummary } from "./content/catalog-counts"
import { metaDescriptions } from "./content/meta-descriptions"
import { guides } from "./guides/meta"
import { componentPath, docsHome, guidePath } from "./paths"
import { componentItems, type RegistryItem } from "./registry"
import { landingDescription, notFoundRoute, siteName } from "./site"

/** What a page's own social card says above its description. */
type SocialCard = { kicker: string; heading: string }

type Route = {
  path: string
  title: string
  description: string
  /** Its own social card; without one, the site's. */
  card?: SocialCard
  /** A page of the docs one reads through, which Open Graph calls an article. */
  article?: boolean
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
  card: { kicker: guide.group === guide.title ? "Guide" : guide.group, heading: guide.title },
  article: true,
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
    description: `All ${catalogSummary} of Eskais UI by category, from buttons and forms to AI agent boards, each with a live demo and its API.`,
    card: { kicker: "Catalogue", heading: `${String(catalogCounts.total)} components, blocks and modules` },
  },
  ...componentItems.map((item) => ({
    path: componentPath(item.name),
    title: componentTitle(item),
    description: metaDescriptions[item.name] ?? item.description ?? "",
    card: { kicker: kinds[item.type] ?? "React", heading: item.title ?? item.name },
    article: true,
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
export type { Route, SocialCard }
