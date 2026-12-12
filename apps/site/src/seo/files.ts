import { indexableRoutes } from "../routes"
import { absoluteUrl, siteName, siteOrigin, tagline, themeColors } from "../site"
import { escapeHtml } from "./html"

function sitemapXml() {
  const urls = indexableRoutes.map((route) => `  <url><loc>${escapeHtml(absoluteUrl(route.path))}</loc></url>`)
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
const siteFiles = (): Record<string, string> => ({
  "sitemap.xml": sitemapXml(),
  "robots.txt": robotsTxt(),
  "site.webmanifest": `${JSON.stringify(webManifest(), null, 2)}\n`,
})

export { robotsTxt, siteFiles, sitemapXml, webManifest }
