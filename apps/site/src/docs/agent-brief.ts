import { guides } from "../guides/meta"
import { shadcnRegistryAdd } from "../package-manager"
import { findItem } from "../registry"
import { blocks, fence, inlineCode, plain } from "../seo/markdown"
import { componentOf, guideOf, loadDetails } from "./docs-modules"
import type { ItemDetails } from "./item-details"
import { itemBrief, markdownUrl } from "./item-markdown"
import { shadcn } from "../release"

const noDetails: ItemDetails = { dependencies: [], registryDependencies: [], modules: [] }

function guideBrief(route: string, slug: string) {
  const guide = guides.find((entry) => entry.slug === slug)
  if (!guide) return undefined
  const covers = guide.covers ?? []
  return blocks(
    `# ${guide.title} (Eskais UI)`,
    plain(guide.description),
    covers.length > 0 &&
      blocks(
        `Registry items it documents: ${covers.map(inlineCode).join(", ")}. Add one with:`,
        fence(`${shadcnRegistryAdd("npm")}\nnpx ${shadcn} add @eskais/<item>`, "bash"),
      ),
    `Full guide as Markdown: ${markdownUrl(route)}`,
  )
}

/** What "Copy for agent" copies for a docs page: install, props and agent actions for a component, then its `.md`. */
async function agentBrief(route: string) {
  const component = componentOf(route)
  const item = component === undefined ? undefined : findItem(component)
  if (item) return itemBrief(item, (await loadDetails(item.name)) ?? noDetails)
  const slug = guideOf(route)
  return (
    (slug === undefined ? undefined : guideBrief(route, slug)) ?? `Eskais UI docs as Markdown: ${markdownUrl(route)}\n`
  )
}

export { agentBrief }
