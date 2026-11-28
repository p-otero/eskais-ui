import { license, version } from "../../../../package.json"
import { crumbsFor, findPage } from "../pages"
import { findRoute } from "../routes"
import { absoluteUrl, repositoryUrl, siteName, tagline } from "../site"

type Thing = { "@type": string; [property: string]: unknown }

const website = { "@type": "WebSite", "@id": `${absoluteUrl("/")}#website`, name: siteName, url: absoluteUrl("/") }

const sourceCode = {
  "@type": "SoftwareSourceCode",
  name: siteName,
  description: tagline,
  url: absoluteUrl("/"),
  codeRepository: repositoryUrl,
  license: `https://spdx.org/licenses/${license}.html`,
  version,
  programmingLanguage: "TypeScript",
}

function breadcrumbs(path: string): Thing[] {
  const crumbs = crumbsFor(path)
  if (crumbs.length < 2) return []
  return [
    {
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((crumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: crumb.label,
        item: absoluteUrl(crumb.route),
      })),
    },
  ]
}

function article(path: string): Thing[] {
  const page = findPage(path)
  if (!page) return []
  return [
    {
      "@type": "TechArticle",
      headline: page.title,
      description: findRoute(path).description,
      url: absoluteUrl(path),
      mainEntityOfPage: absoluteUrl(path),
      inLanguage: "en",
      articleSection: page.section,
      isPartOf: { "@id": website["@id"] },
    },
  ]
}

/** Schema.org data about the page at `path`, all of it taken from the site and package.json. */
function jsonLd(path: string) {
  const route = findRoute(path)
  if (route.noindex) return undefined
  const page = route.canonical ?? route.path
  const things: Thing[] =
    page === "/"
      ? [{ ...website, description: tagline, inLanguage: "en" }, sourceCode]
      : [website, ...breadcrumbs(page), ...article(page)]
  return { "@context": "https://schema.org", "@graph": things }
}

// Security: JSON may hold `</script>`; an escaped `<` can't end the element it's written into.
const serializeJsonLd = (data: object) => JSON.stringify(data).replaceAll("<", "\\u003c")

export { jsonLd, serializeJsonLd }
