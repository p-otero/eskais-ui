import { adaptersOf, findItem } from "../registry"
import { siteOrigin } from "../site"
import { findElement, parseHtml } from "../seo/html-tree"
import { htmlToMarkdown } from "../seo/html-markdown"
import { markdownOf, markdownRoutes } from "../seo/llms"
import { componentOf, guideOf, loadDetails } from "./docs-modules"
import { exampleSourceFiles } from "./example-sources"
import type { ItemDetails } from "./item-details"
import { itemMarkdown, itemSummaryMarkdown } from "./item-markdown"

const noDetails: ItemDetails = { dependencies: [], registryDependencies: [], modules: [] }

const details = async (name: string) => (await loadDetails(name)) ?? noDetails

async function componentMarkdown(name: string) {
  const item = findItem(name)
  if (!item) return undefined
  const adapters = await Promise.all(
    adaptersOf(name).map(async (adapter) => ({ item: adapter, docs: (await details(adapter.name)).docs })),
  )
  const own = await details(name)
  const page = itemMarkdown({ item, details: own, examples: (await exampleSourceFiles(name)) ?? [], adapters })
  return { page, summary: itemSummaryMarkdown(item, own) }
}

function guideMarkdown(route: string, html: string) {
  const article = findElement(parseHtml(html), (element) => "data-docs-article" in element.attributes)
  if (!article) throw new Error(`${route} has no [data-docs-article] to convert`)
  const markdown = htmlToMarkdown(article, { origin: siteOrigin, markdownOf })
  const [title = "", ...rest] = markdown.split("\n")
  const page = `${title}\n\n- Page: ${siteOrigin}${route}/\n${rest.join("\n")}`
  return { page, summary: page }
}

/**
 * The `.md` of a docs page from its route and prerendered markup, and what `llms-full.txt` keeps of it, or nothing for
 * a page without one.
 */
async function pageMarkdown(route: string, html: string) {
  if (!markdownRoutes().includes(route)) return undefined
  const component = componentOf(route)
  if (component) return componentMarkdown(component)
  return guideOf(route) === undefined ? undefined : guideMarkdown(route, html)
}

export { pageMarkdown }
