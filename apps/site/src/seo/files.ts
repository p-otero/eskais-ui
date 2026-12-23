import { indexableRoutes } from "../routes"
import { absoluteUrl, siteName, siteOrigin, tagline, themeColors } from "../site"
import { escapeHtml } from "./html"

/** The sitemap, with the date each page last changed where `lastModified` (by route) knows it. */
function sitemapXml(lastModified: Record<string, string> = {}) {
  const urls = indexableRoutes.map(({ path }) => {
    const date = lastModified[path]
    const lastmod = date === undefined ? "" : `<lastmod>${date}</lastmod>`
    return `  <url><loc>${escapeHtml(absoluteUrl(path))}</loc>${lastmod}</url>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n")
}

// Spec: robots.txt has no field for llms.txt (llmstxt.org), so a comment points crawlers and agents at it; every docs
// page links its own `.md` with `rel="alternate"`, which keeps them out of the sitemap as duplicates of the pages.
const robotsTxt = () =>
  `User-agent: *\nAllow: /\n\n# Docs for language models: ${siteOrigin}/llms.txt and ${siteOrigin}/llms-full.txt\n\nSitemap: ${siteOrigin}/sitemap.xml\n`

const icon = (src: string, sizes: string, purpose: string) => ({ src, sizes, type: "image/png", purpose })

function webManifest() {
  return {
    name: siteName,
    short_name: siteName,
    description: tagline,
    lang: "en",
    start_url: "/",
    scope: "/",
    display: "minimal-ui",
    background_color: themeColors.light,
    theme_color: themeColors.light,
    icons: [
      icon("icon-192.png", "192x192", "any"),
      icon("icon-512.png", "512x512", "any"),
      icon("icon-maskable-512.png", "512x512", "maskable"),
    ],
  }
}

/** Files beside the pages, by the name they're served under. */
const siteFiles = (lastModified: Record<string, string> = {}): Record<string, string> => ({
  "sitemap.xml": sitemapXml(lastModified),
  "robots.txt": robotsTxt(),
  "site.webmanifest": `${JSON.stringify(webManifest(), null, 2)}\n`,
})

export { robotsTxt, siteFiles, sitemapXml, webManifest }
