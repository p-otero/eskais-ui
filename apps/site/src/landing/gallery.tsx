import { lazy, useState, type ComponentType, type LazyExoticComponent } from "react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Link } from "@/components/ui/link"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

import { catalogSummary } from "../content/catalog-counts"
import { categories, type CategoryName } from "../content/categories"
import { findItem } from "../registry"
import { linkTo } from "../router"
import { Deferred } from "./deferred"
import { LandingSection } from "./landing-section"
import { PreviewScope, PreviewSwitcher } from "./preview-scope"

type LiveDemo = { name: string; stage: string }

type Group = {
  id: string
  label: string
  categories: readonly CategoryName[]
  live: readonly LiveDemo[]
}

// Perf: each stage is at least as tall as its demo once loaded and grows to the tallest in its row; the demo scrolls
// inside it, so the tile keeps its size.
const groups: readonly Group[] = [
  {
    id: "forms",
    label: "Forms",
    categories: ["Forms"],
    live: [
      { name: "form", stage: "min-h-108" },
      { name: "recurrence-field", stage: "min-h-108" },
      { name: "date-picker", stage: "min-h-54" },
      { name: "color-picker", stage: "min-h-67" },
      { name: "combobox", stage: "min-h-24" },
      { name: "range-histogram", stage: "min-h-67" },
    ],
  },
  {
    id: "overlays",
    label: "Overlays",
    categories: ["Overlays"],
    live: [
      { name: "morph", stage: "min-h-42 narrow:min-h-76" },
      { name: "confirm-button", stage: "min-h-35" },
      { name: "drawer", stage: "min-h-28" },
      { name: "popover", stage: "min-h-17" },
      { name: "dropdown-menu", stage: "min-h-17" },
      { name: "command", stage: "min-h-17" },
    ],
  },
  {
    id: "navigation",
    label: "Navigation and layout",
    categories: ["Navigation", "Layout", "Foundations"],
    live: [
      { name: "tabs", stage: "min-h-24" },
      { name: "navigation-menu", stage: "min-h-17" },
      { name: "menubar", stage: "min-h-18" },
      { name: "breadcrumb", stage: "min-h-13" },
      { name: "pagination", stage: "min-h-28" },
      { name: "accordion", stage: "min-h-50" },
    ],
  },
  {
    id: "data",
    label: "Data and feedback",
    categories: ["Data", "Server data", "Feedback"],
    live: [
      { name: "data-table", stage: "min-h-78" },
      { name: "chart", stage: "min-h-79" },
      { name: "tree", stage: "min-h-98" },
      { name: "stat", stage: "min-h-115" },
      { name: "skeleton-of", stage: "min-h-60" },
      { name: "alert", stage: "min-h-105" },
    ],
  },
  {
    id: "agents",
    label: "Agents",
    categories: ["Agent tasks", "Assistants"],
    live: [
      { name: "prompt-composer", stage: "min-h-46" },
      { name: "conversation-list", stage: "min-h-46" },
      { name: "kill-switch", stage: "min-h-38" },
      { name: "page-steps", stage: "min-h-80" },
      { name: "page-assistant", stage: "min-h-80" },
      { name: "activity-log", stage: "min-h-80" },
      { name: "tool-approval", stage: "min-h-120" },
      { name: "memory-card", stage: "min-h-120" },
      { name: "attempt-timeline", stage: "min-h-120" },
    ],
  },
  {
    id: "code",
    label: "Code, git and diff",
    categories: ["Editor", "Diff", "Git"],
    live: [
      { name: "code-block", stage: "min-h-100" },
      { name: "log-viewer", stage: "min-h-104" },
      { name: "terminal", stage: "min-h-90" },
      { name: "text-diff", stage: "min-h-54" },
      { name: "commit-history", stage: "min-h-78" },
      { name: "git-tree", stage: "min-h-110" },
    ],
  },
  {
    id: "instruments",
    label: "Instruments, signs and 3D",
    categories: ["Instruments", "3D", "Signs"],
    live: [
      { name: "model-viewer", stage: "min-h-120" },
      { name: "neon-sign", stage: "min-h-74" },
      { name: "teletext", stage: "min-h-65" },
      { name: "vinyl-scrubber", stage: "min-h-104" },
      { name: "safe-dial", stage: "min-h-106" },
      { name: "led-matrix", stage: "min-h-29" },
    ],
  },
  {
    id: "accounts",
    label: "Accounts",
    categories: ["Accounts"],
    live: [
      { name: "pairing-code", stage: "min-h-120" },
      { name: "secret-fingerprint", stage: "min-h-27" },
      { name: "connected-account", stage: "min-h-120" },
      { name: "device-code-prompt", stage: "min-h-90" },
    ],
  },
  {
    id: "blocks",
    label: "Blocks and App SDK",
    categories: ["Blocks", "App SDK"],
    live: [
      { name: "resource-list", stage: "min-h-104" },
      { name: "nav-appearance-menu", stage: "min-h-104" },
      { name: "steps", stage: "min-h-104" },
    ],
  },
]

// Perf: the examples' imports, with the files each one preloads, load with the first tile that nears the viewport.
const demos = Object.fromEntries(
  groups
    .flatMap((group) => group.live)
    .map(({ name }) => [
      name,
      lazy(async () => {
        const { loaders } = await import("./gallery-demos")
        const load = loaders[name]
        if (!load) throw new Error(`No example for ${name}`)
        return load()
      }),
    ]),
)

const titleOf = (name: string) => findItem(name)?.title ?? name
const routeOf = (name: string) => `/docs/components/${name}`

function LiveTile({
  name,
  demo: Demo,
  stage,
}: {
  name: string
  demo?: LazyExoticComponent<ComponentType>
  stage: string
}) {
  return (
    <Card data-slot="gallery-tile" className="relative min-w-0 gap-group">
      <CardHeader>
        <CardTitle headingLevel={4}>
          <Link
            {...linkTo(routeOf(name))}
            variant="plain"
            className="rounded-sm outline-none after:absolute after:inset-0 after:rounded-surface focus-visible:after:ring-2 focus-visible:after:ring-ring hover:underline"
          >
            {titleOf(name)}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="relative z-10 flex flex-1 flex-col">
        <Deferred className={cn("relative flex-1 rounded-surface bg-muted", stage)}>
          {Demo && (
            <ScrollArea data-scroll-fade="" className="absolute! inset-0">
              <ScrollAreaViewport className="flex px-group py-group">
                <div className="m-auto flex w-full min-w-0 justify-center">
                  <Demo />
                </div>
              </ScrollAreaViewport>
              <ScrollAreaScrollbar data-agent-hidden="" />
              <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
            </ScrollArea>
          )}
        </Deferred>
      </CardContent>
    </Card>
  )
}

function Index({ group }: { group: Group }) {
  const sections = categories.filter((category) => group.categories.some((name) => name === category.name))
  return (
    <div className="flex flex-col gap-group">
      {sections.map((section) => (
        <nav key={section.name} aria-label={`${section.name} components`} className="flex flex-col gap-items">
          <h4 className="text-meta tracking-meta text-muted-foreground uppercase">
            {section.name} · {section.items.length}
          </h4>
          <ul className="flex flex-wrap gap-items">
            {section.items.map((name) => (
              <li key={name}>
                <Link
                  {...linkTo(routeOf(name))}
                  variant="plain"
                  className="flex min-h-6 items-center rounded-control border bg-card px-inset-chip py-inset-chip text-body-sm hover:border-input-strong hover:underline"
                >
                  {titleOf(name)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}
    </div>
  )
}

const switcherClassName = "sticky top-(--topbar-height) z-sticky border-b bg-background"

const gridClassName = cn(
  "grid grid-cols-3 gap-items pt-group max-lg:grid-cols-2 max-md:grid-cols-1",
  "data-backdrop:mt-group data-backdrop:rounded-surface data-backdrop:bg-linear-to-br data-backdrop:from-info-border data-backdrop:via-violet-soft data-backdrop:to-success-border data-backdrop:p-group",
)

function Gallery() {
  const [selected, setSelected] = useState(groups[0]!.id)
  return (
    <LandingSection
      id="gallery"
      title={`${catalogSummary}. Restyle them here.`}
      description="Every tile is the component's own example, loaded as it scrolls into view. Style, density, radius and palette are attributes on any element: the switcher sets them on this grid."
    >
      <Tabs value={selected} onValueChange={(next) => next && setSelected(next)} className="flex flex-col gap-group">
        <TabsList aria-label="Component categories" className="max-w-full self-start">
          <TabsIndicator />
          {groups.map((group) => (
            <TabsTab key={group.id} value={group.id}>
              {group.label}
            </TabsTab>
          ))}
        </TabsList>
        {groups.map((group) => (
          <TabsPanel key={group.id} value={group.id} keepMounted className="flex flex-col gap-section">
            <h3 className="sr-only">{group.label}</h3>
            {group.id === selected && group.live.length > 0 && (
              <div className="flex flex-col">
                <PreviewSwitcher className={switcherClassName} />
                <PreviewScope backdrop className={gridClassName}>
                  {group.live.map((demo) => (
                    <LiveTile key={demo.name} name={demo.name} demo={demos[demo.name]} stage={demo.stage} />
                  ))}
                </PreviewScope>
              </div>
            )}
            <Index group={group} />
          </TabsPanel>
        ))}
      </Tabs>
    </LandingSection>
  )
}

export { Gallery }
