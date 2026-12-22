import { findPage } from "../pages"
import { markdownPath, socialCardPath } from "../paths"
import { findRoute, type Route } from "../routes"
import { absoluteUrl, siteName, siteOrigin } from "../site"
import { jsonLd, serializeJsonLd } from "./json-ld"

type Attributes = Record<string, string>
const HeadTagName = { meta: "meta", link: "link", script: "script" } as const
type HeadTagName = (typeof HeadTagName)[keyof typeof HeadTagName]

type HeadTag = { tag: HeadTagName; attributes: Attributes; text?: string }
type Head = { title: string; tags: HeadTag[] }

/** Marks the tags that belong to the page shown, so navigating replaces them. */
const managed = "data-page-head"

const ogImage = {
  url: absoluteUrl("/").concat("og.png"),
  width: "1200",
  height: "630",
  type: "image/png",
  alt: "Eskais UI: React components people and their agents can operate",
}

/** The page's own card when it has one, the site's otherwise. */
function socialImage({ card, path, canonical }: Route) {
  if (!card) return ogImage
  return {
    ...ogImage,
    url: `${siteOrigin}${socialCardPath(canonical ?? path)}`,
    alt: `${siteName}: ${card.heading}, ${card.kicker}`,
  }
}

const meta = (attributes: Attributes): HeadTag => ({ tag: "meta", attributes })
const named = (name: string, content: string) => meta({ name, content })
const property = (name: string, content: string) => meta({ property: name, content })

function pageHead(path: string): Head {
  const route = findRoute(path)
  const url = absoluteUrl(route.canonical ?? route.path)
  const data = jsonLd(path)
  const image = socialImage(route)
  const tags = [
    named("description", route.description),
    ...(route.noindex
      ? [named("robots", "noindex")]
      : [{ tag: "link" as const, attributes: { rel: "canonical", href: url } }]),
    ...(findPage(route.path)
      ? [
          {
            tag: "link" as const,
            attributes: { rel: "alternate", type: "text/markdown", href: `${siteOrigin}${markdownPath(route.path)}` },
          },
        ]
      : []),
    property("og:type", route.article ? "article" : "website"),
    property("og:site_name", siteName),
    property("og:locale", "en_US"),
    property("og:title", route.title),
    property("og:description", route.description),
    ...(route.noindex ? [] : [property("og:url", url)]),
    property("og:image", image.url),
    property("og:image:type", image.type),
    property("og:image:width", image.width),
    property("og:image:height", image.height),
    property("og:image:alt", image.alt),
    named("twitter:card", "summary_large_image"),
    named("twitter:title", route.title),
    named("twitter:description", route.description),
    named("twitter:image", image.url),
    named("twitter:image:alt", image.alt),
    ...(data
      ? [{ tag: "script" as const, attributes: { type: "application/ld+json" }, text: serializeJsonLd(data) }]
      : []),
  ]
  return { title: route.title, tags }
}

export { managed, ogImage, pageHead, socialImage }
export type { Head, HeadTag }
