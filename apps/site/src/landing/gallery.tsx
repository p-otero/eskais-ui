import { lazy, useState, type ComponentType, type LazyExoticComponent } from "react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Link } from "@/components/ui/link"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { SectionHeading } from "@/components/ui/section-heading"
import { cn } from "@/lib/utils"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

import { categories, type CategoryName } from "../content/categories"
import { linkTo } from "../router"
import { Deferred } from "./deferred"
import { PreviewScope, PreviewSwitcher } from "./preview-scope"

type Group = {
  id: string
  label: string
  categories: readonly CategoryName[]
  live: readonly string[]
  wide?: readonly string[]
  stage: string
}

const groups: readonly Group[] = [
  {
    id: "forms",
    label: "Forms",
    categories: ["Forms"],
    live: ["combobox", "date-picker", "otp-input", "slider", "color-picker", "token-input"],
    stage: "h-80",
  },
  {
    id: "overlays",
    label: "Overlays",
    categories: ["Overlays"],
    live: ["dialog", "confirm-button", "drawer", "popover", "dropdown-menu", "command"],
    stage: "h-48",
  },
  {
    id: "navigation",
    label: "Navigation and layout",
    categories: ["Navigation", "Layout", "Foundations"],
    live: ["tabs", "navigation-menu", "menubar", "breadcrumb", "pagination", "accordion"],
    stage: "h-56",
  },
  {
    id: "data",
    label: "Data and feedback",
    categories: ["Data", "Server data", "Feedback"],
    live: ["data-table", "chart", "tree", "stat", "alert", "meter"],
    stage: "h-80",
  },
  {
    id: "agents",
    label: "Agents",
    categories: ["Agent tasks"],
    live: ["conversation-list", "memory-card", "kill-switch", "activity-log", "attempt-timeline"],
    wide: ["activity-log"],
    stage: "h-80",
  },
  {
    id: "code",
    label: "Code, git and diff",
    categories: ["Editor", "Diff", "Git"],
    live: ["code-block", "log-viewer", "terminal", "text-diff", "commit-history", "git-tree"],
    stage: "h-80",
  },
  {
    id: "media",
    label: "Media and 3D",
    categories: ["3D", "Signs"],
    live: ["model-viewer", "neon-sign", "teletext", "vinyl-scrubber", "safe-dial", "led-matrix"],
    wide: ["model-viewer", "led-matrix"],
    stage: "h-96",
  },
  {
    id: "accounts",
    label: "Accounts",
    categories: ["Accounts"],
    live: ["pairing-code", "secret-fingerprint", "connected-account", "device-code-prompt"],
    wide: ["pairing-code", "connected-account"],
    stage: "h-96",
  },
  {
    id: "blocks",
    label: "Blocks and App SDK",
    categories: ["Blocks", "App SDK"],
    live: [],
    stage: "h-80",
  },
]

// Perf: the examples' imports, with the files each one preloads, load with the first tile that nears the viewport.
const demos = Object.fromEntries(
  groups
    .flatMap((group) => group.live)
    .map((name) => [
      name,
      lazy(async () => {
        const { loaders } = await import("./gallery-demos")
        const load = loaders[name]
        if (!load) throw new Error(`No example for ${name}`)
        return load()
      }),
    ]),
)

const acronyms: Record<string, string> = { otp: "OTP", url: "URL", ansi: "ANSI", tv: "TV", led: "LED", sdk: "SDK" }

// Perf: titles come from the item's name, so the landing doesn't load the registry's metadata.
const titleOf = (name: string) =>
  name
    .split("-")
    .map((word) => acronyms[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
const routeOf = (name: string) => `/docs/components/${name}`

function LiveTile({
  name,
  demo: Demo,
  stage,
  wide,
}: {
  name: string
  demo?: LazyExoticComponent<ComponentType>
  stage: string
  wide: boolean
}) {
  return (
    <Card data-slot="gallery-tile" className={cn("relative min-w-0 gap-group", wide && "lg:col-span-2")}>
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
      <CardContent className="relative z-10">
        <Deferred className={cn("rounded-surface border bg-background", stage)}>
          {Demo && (
            <ScrollArea className="size-full">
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
                  className="flex min-h-6 items-center rounded-full border bg-card px-inset-chip py-inset-chip text-body-sm hover:border-input-strong hover:underline"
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

const total = categories.reduce((sum, category) => sum + category.items.length, 0)

function Gallery() {
  const [selected, setSelected] = useState(groups[0]!.id)
  return (
    <section aria-labelledby="gallery-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="gallery-title"
        eyebrow="Gallery"
        title={`All ${String(total)} items, with live previews.`}
        description="Every tile is the component's own example, loaded as it scrolls into view. Restyle them all with the switcher: style, density, radius and palette are attributes on any element."
      />
      <PreviewSwitcher />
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
              <PreviewScope className="grid grid-cols-3 gap-items max-lg:grid-cols-2 max-md:grid-cols-1">
                {group.live.map((name) => (
                  <LiveTile
                    key={name}
                    name={name}
                    demo={demos[name]}
                    stage={group.stage}
                    wide={group.wide?.some((wide) => wide === name) ?? false}
                  />
                ))}
              </PreviewScope>
            )}
            <Index group={group} />
          </TabsPanel>
        ))}
      </Tabs>
    </section>
  )
}

export { Gallery }
