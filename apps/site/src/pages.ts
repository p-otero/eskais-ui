import { categories, slug } from "./content/categories"
import { guideGroups, guides, type GuideGroup } from "./guides/meta"
import { findItem } from "./registry"
import { componentPath, componentsIndexPath, docsHome, guidePath } from "./paths"

type DocPage = {
  route: string
  title: string
  description: string
  section: string
  keywords: string[]
}

type Crumb = { label: string; route: string }

const guideSection = (name: GuideGroup) => ({
  name,
  pages: guides
    .filter((guide) => guide.group === name)
    .map((guide) => ({
      route: guidePath(guide.slug),
      title: guide.title,
      description: guide.description,
      section: name,
      keywords: guide.covers ?? [],
    })),
})

const docSections: { name: string; pages: DocPage[] }[] = [
  ...guideGroups.map(guideSection),
  ...categories.map((category) => ({
    name: category.name,
    pages: category.items.map((name) => {
      const item = findItem(name)
      return {
        route: componentPath(name),
        title: item?.title ?? name,
        description: item?.description ?? "",
        section: category.name,
        keywords: [name],
      }
    }),
  })),
]

const docPages = docSections.flatMap((section) => section.pages)

const findPage = (route: string) => docPages.find((page) => page.route === route)

function neighbours(route: string) {
  const index = docPages.findIndex((page) => page.route === route)
  if (index === -1) return { previous: undefined, next: undefined }
  return { previous: docPages[index - 1], next: docPages[index + 1] }
}

/** The component page of a registry item, or the guide that documents it. */
function pageOfItem(name: string): DocPage | undefined {
  return findPage(componentPath(name)) ?? docPages.find((page) => page.keywords.includes(name))
}

function crumbsFor(route: string): Crumb[] {
  if (route === componentsIndexPath) {
    return [
      { label: "Docs", route: docsHome },
      { label: "Components", route },
    ]
  }
  const page = findPage(route)
  if (!page) return []
  const category = page.route.startsWith("/docs/components/")
    ? [{ label: page.section, route: `/docs/components#${slug(page.section)}` }]
    : []
  const parents = [{ label: "Docs", route: docsHome }, ...category].filter((crumb) => crumb.route !== route)
  return [...parents, { label: page.title, route }]
}

export { crumbsFor, docPages, docSections, findPage, neighbours, pageOfItem }
export type { Crumb, DocPage }
