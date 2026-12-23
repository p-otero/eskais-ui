import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import packageJson from "../package.json"
import { metaDescriptions } from "../apps/site/src/content/meta-descriptions"
import { crumbsFor, docPages, pageOfItem } from "../apps/site/src/pages"
import { items, componentItems } from "../apps/site/src/registry"
import { findRoute, indexableRoutes, notFound, routes } from "../apps/site/src/routes"
import { applyHead } from "../apps/site/src/seo/apply-head"
import { robotsTxt, sitemapXml, webManifest } from "../apps/site/src/seo/files"
import { ogImage, pageHead, socialImage } from "../apps/site/src/seo/head"
import { headHtml } from "../apps/site/src/seo/html"
import { jsonLd, serializeJsonLd } from "../apps/site/src/seo/json-ld"
import { uiSdkVersion } from "../apps/site/src/release"
import { absoluteUrl, hrefFor } from "../apps/site/src/site"

const publicFile = (name: string) => join(import.meta.dirname, "..", "apps", "site", "public", name)

function repeated(values: string[]) {
  return values.filter((value, index) => values.indexOf(value) !== index)
}

function things(path: string) {
  const data = jsonLd(path)
  return Object.fromEntries((data?.["@graph"] ?? []).map((thing) => [thing["@type"], thing]))
}

const pngSize = (name: string) => {
  const file = readFileSync(publicFile(name))
  return `${String(file.readUInt32BE(16))}x${String(file.readUInt32BE(20))}`
}

const image = (path: string) => socialImage(findRoute(path))
const type = (path: string) => pageHead(path).tags.find(({ attributes }) => attributes.property === "og:type")

const read = (selector: string, attribute: string) =>
  [...document.head.querySelectorAll(selector)].map((element) => element.getAttribute(attribute))

describe("titles and descriptions", () => {
  it("are unique on every indexable page", () => {
    expect(repeated(indexableRoutes.map((route) => route.title))).toEqual([])
    expect(repeated(indexableRoutes.map((route) => route.description))).toEqual([])
  })

  it("fit a search result", () => {
    const outside = indexableRoutes.filter(
      ({ title, description }) =>
        title.length < 15 || title.length > 65 || description.length < 70 || description.length > 160,
    )
    expect(outside.map(({ path, title, description }) => [path, title.length, description.length])).toEqual([])
  })

  it("are written for every component, and for nothing else", () => {
    expect(Object.keys(metaDescriptions).toSorted()).toEqual(componentItems.map((item) => item.name).toSorted())
  })
})

describe("addresses", () => {
  it("end in a slash, with a fragment after it", () => {
    expect(hrefFor("/")).toBe("/")
    expect(hrefFor("/docs/theming")).toBe("/docs/theming/")
    expect(hrefFor("/docs/components#forms")).toBe("/docs/components/#forms")
    expect(absoluteUrl("/docs/theming")).toBe("https://ui.eskais.com/docs/theming/")
  })

  it("send /docs to the installation guide and keep it out of the sitemap", () => {
    expect(findRoute("/docs").canonical).toBe("/docs/installation")
    expect(headHtml("/docs")).toContain('<link rel="canonical" href="https://ui.eskais.com/docs/installation/"')
    expect(sitemapXml()).not.toContain("<loc>https://ui.eskais.com/docs/</loc>")
  })

  it("make an unknown route the not found page, out of the index", () => {
    expect(findRoute("/docs/nothing/here")).toBe(notFound)
    expect(headHtml("/404")).toContain('content="noindex"')
    expect(headHtml("/404")).not.toContain("canonical")
  })
})

describe("sitemap, robots and manifest", () => {
  it("list every indexable page once and no other", () => {
    const listed = [...sitemapXml().matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])
    expect(listed).toEqual(indexableRoutes.map((route) => absoluteUrl(route.path)))
    expect(listed).toHaveLength(routes.length - 2)
    expect(sitemapXml()).not.toContain("lastmod")
  })

  it("say when a page last changed, where git knows it", () => {
    expect(sitemapXml({ "/docs/theming": "2026-12-01T10:00:00Z" })).toContain(
      "<url><loc>https://ui.eskais.com/docs/theming/</loc><lastmod>2026-12-01T10:00:00Z</lastmod></url>",
    )
  })

  it("point crawlers at the sitemap and close nothing to them", () => {
    expect(robotsTxt()).toContain("Sitemap: https://ui.eskais.com/sitemap.xml")
    expect(robotsTxt()).not.toContain("Disallow")
  })

  it("name icons that exist at their size", () => {
    const { icons } = webManifest()
    expect(icons.map((icon) => [icon.sizes, icon.purpose])).toEqual([
      ["192x192", "any"],
      ["512x512", "any"],
      ["512x512", "maskable"],
    ])
    for (const icon of icons) {
      expect(existsSync(publicFile(icon.src)), icon.src).toBe(true)
      expect(pngSize(icon.src)).toBe(icon.sizes)
    }
  })
})

describe("social cards", () => {
  it("use an image of the size they say", () => {
    expect(pngSize("og.png")).toBe(`${ogImage.width}x${ogImage.height}`)
    expect(readFileSync(publicFile("og.png")).byteLength).toBeLessThan(300_000)
  })

  it("are the page's own on a guide, a component and the catalogue, and the site's elsewhere", () => {
    expect(image("/docs/components/button")).toMatchObject({
      url: "https://ui.eskais.com/og/docs/components/button.png",
      alt: "Eskais UI: Button, React component",
    })
    expect(image("/docs/app-sdk-data").url).toBe("https://ui.eskais.com/og/docs/app-sdk-data.png")
    expect(image("/docs/components").url).toBe("https://ui.eskais.com/og/docs/components.png")
    expect(image("/docs").url).toBe("https://ui.eskais.com/og/docs/installation.png")
    expect(image("/")).toBe(ogImage)
    expect(image("/404")).toBe(ogImage)
  })

  it("call reading pages articles and the rest the website, without naming an X account", () => {
    expect(type("/")?.attributes.content).toBe("website")
    expect(type("/docs/components")?.attributes.content).toBe("website")
    expect(type("/docs/theming")?.attributes.content).toBe("article")
    expect(type("/docs/components/button")?.attributes.content).toBe("article")
    expect(type("/404")?.attributes.content).toBe("website")
    for (const route of routes) {
      const names = pageHead(route.path).tags.map(({ attributes }) => attributes.name)
      expect(names).not.toContain("twitter:site")
      expect(names).not.toContain("twitter:creator")
    }
  })

  it("carry the page's own title, description and address", () => {
    const route = findRoute("/docs/components/button")
    const contents = pageHead(route.path).tags.map(({ attributes }) => [
      attributes.property ?? attributes.name,
      attributes.content,
    ])
    expect(contents).toEqual(
      expect.arrayContaining([
        ["og:title", route.title],
        ["og:description", route.description],
        ["og:url", "https://ui.eskais.com/docs/components/button/"],
        ["twitter:card", "summary_large_image"],
      ]),
    )
  })
})

describe("structured data", () => {
  it("describes the site and its source on the home page, from package.json and the LICENSE", () => {
    const license = readFileSync(join(import.meta.dirname, "..", "LICENSE"), "utf8")
    const { WebSite, SoftwareSourceCode } = things("/")
    expect(WebSite?.url).toBe("https://ui.eskais.com/")
    expect(SoftwareSourceCode).toMatchObject({
      codeRepository: "https://github.com/p-otero/eskais-ui",
      license: "https://spdx.org/licenses/MIT.html",
      version: packageJson.version,
    })
    expect(license.startsWith("MIT License")).toBe(true)
  })

  it("repeats the page's visible breadcrumb", () => {
    const { BreadcrumbList } = things("/docs/components/button")
    expect(BreadcrumbList?.itemListElement).toEqual(
      crumbsFor("/docs/components/button").map((crumb, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: crumb.label,
        item: absoluteUrl(crumb.route),
      })),
    )
  })

  it("makes a TechArticle of every guide and component, with no author, date or rating", () => {
    for (const page of docPages) {
      const { TechArticle } = things(page.route)
      expect(TechArticle, page.route).toMatchObject({ headline: page.title, url: absoluteUrl(page.route) })
      expect(Object.keys(TechArticle ?? {})).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/author|date|publisher|rating|review/i)]),
      )
    }
  })

  it("can't close the script it's written into", () => {
    const text = serializeJsonLd({ name: "</script><script>alert(1)</script>" })
    expect(text).not.toContain("<")
    expect(JSON.parse(text)).toEqual({ name: "</script><script>alert(1)</script>" })
  })
})

describe("navigating on the client", () => {
  it("replaces the page's title, description, canonical, card and structured data", () => {
    document.head.innerHTML = `<meta name="viewport" content="x">${headHtml("/docs/components/button")}`
    applyHead("/docs/theming")
    expect(document.title).toBe(findRoute("/docs/theming").title)
    expect(read('meta[name="description"]', "content")).toEqual([findRoute("/docs/theming").description])
    expect(read('link[rel="canonical"]', "href")).toEqual(["https://ui.eskais.com/docs/theming/"])
    expect(read('meta[property="og:url"]', "content")).toEqual(["https://ui.eskais.com/docs/theming/"])
    expect(read('meta[name="viewport"]', "content")).toEqual(["x"])
    const data = [...document.head.querySelectorAll('script[type="application/ld+json"]')]
    expect(data).toHaveLength(1)
    expect(data[0]?.textContent).toContain("https://ui.eskais.com/docs/theming/")
  })
})

describe("related pages", () => {
  it("send an item without a page to the guide that covers it", () => {
    expect(pageOfItem("button")?.route).toBe("/docs/components/button")
    expect(pageOfItem("theme")?.route).toBe("/docs/theming")
    expect(pageOfItem("utils")?.route).toBe("/docs/installation")
  })
})

it("pins the UI SDK version the registry installs", () => {
  const pins = items.flatMap((item) => item.dependencies ?? []).filter((name) => name.startsWith("@ui-sdk/react@"))
  expect([...new Set(pins)]).toEqual([`@ui-sdk/react@${uiSdkVersion}`])
})
