import registry from "../../../registry.json"

type RegistryFile = { path: string; type: string; target?: string }

type RegistryItem = {
  name: string
  type: string
  title?: string
  description?: string
  docs?: string
  dependencies?: string[]
  registryDependencies?: string[]
  files?: RegistryFile[]
  meta?: { adapterOf?: string }
}

const items: RegistryItem[] = registry.items

const guideItems = [
  "utils",
  "lint-rules",
  "test-utils",
  "theme",
  "theme-compact",
  "theme-glass",
  "theme-liquid",
  "palettes",
  "font-geist",
  "font-inter",
  "icon",
  "row-navigation",
  "virtual-rows",
  "trail-rows",
  "url-param",
  "eskais-ui-skill",
  "eskais-mockup-skill",
  "eskais-mockup-cli",
  "eskais-perf-skill",
  "eskais-app-sdk-skill",
  "locale",
  "action-refusal",
  "rejection-content",
  "narrow",
  "change-reason",
  "orientation",
  "object-fit",
  "sort-direction",
  "size",
  "align",
  "request-status",
  "composer",
  "sidebar-placement",
  "height-mode",
  "three-stage",
  "duration-text",
  "number-text",
  "visual-viewport",
  "mobile-nav-height",
  "fields",
  "resource-kit",
  "resource-actions",
  "resource-status",
  "resource-conflict",
  "resource-routes",
  "resource-screen",
  "resource-own-screen",
  "resource-related-list",
  "nav-command",
  "app-next-backend",
  "elapsed-seconds",
  "announce-change",
  "use-media-query",
  "lazy-part",
  "sidebar-rail",
  "sheet-reader",
]

const adapterItems = items.filter((item) => item.meta?.adapterOf !== undefined)

const componentItems = items.filter((item) => !guideItems.includes(item.name) && !adapterItems.includes(item))

function adaptersOf(name: string) {
  return adapterItems.filter((item) => item.meta?.adapterOf === name)
}

function findItem(name: string) {
  return items.find((item) => item.name === name)
}

export { adapterItems, adaptersOf, componentItems, findItem, guideItems, items }
export type { RegistryFile, RegistryItem }
