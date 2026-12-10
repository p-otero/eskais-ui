import { BotIcon, DatabaseIcon, PaletteIcon, type LucideIcon } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Link } from "@/components/ui/link"
import { IconTile } from "@/components/ui/list-item"
import type { Tone } from "@/lib/tone"

import { categories } from "../content/categories"
import { palettes } from "../appearance"
import { linkTo } from "../router"

type Pillar = {
  icon: LucideIcon
  tone: Tone
  title: string
  description: string
  route: string
  link: string
}

const pillars: Pillar[] = [
  {
    icon: BotIcon,
    tone: "info",
    title: "Agent-ready by construction",
    description:
      "Every control is a UI SDK part, so an agent finds it by its accessible name and acts on it. An action that can't run says why, and anything destructive waits for a person.",
    route: "/docs/agents",
    link: "How agents operate the UI",
  },
  {
    icon: PaletteIcon,
    tone: "violet",
    title: "One set of tokens, every look",
    description:
      "Spacing, type, elevation and tone are roles, not numbers. Density, radius, palette, glass and dark mode switch at runtime with an attribute on any element.",
    route: "/docs/theming",
    link: "Theming",
  },
  {
    icon: DatabaseIcon,
    tone: "success",
    title: "App SDK for data apps",
    description:
      "Declare resources, actions, permissions and navigation once over REST or your own service. The blocks render tables, forms, records and the app shell.",
    route: "/docs/app-sdk",
    link: "The App SDK guide",
  },
]

const components = categories.reduce((sum, category) => sum + category.items.length, 0)

const figures = [
  { value: String(components), label: "components, blocks and helpers" },
  { value: String(categories.length), label: "categories" },
  { value: String(palettes.length), label: "palettes, light and dark" },
  { value: "2 × 5", label: "densities and radii" },
]

function Pillars() {
  return (
    <section aria-labelledby="pillars-title" className="flex flex-col gap-section py-section">
      <h2 id="pillars-title" className="sr-only">
        Why Eskais UI
      </h2>
      <dl className="grid grid-cols-4 gap-items rounded-surface border bg-card p-inset-surface max-md:grid-cols-2">
        {figures.map((figure) => (
          <div key={figure.label} className="flex flex-col-reverse gap-inline">
            <dt className="text-body-sm text-muted-foreground">{figure.label}</dt>
            <dd className="text-display-sm tracking-tight tabular-nums">{figure.value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-3 gap-items max-lg:grid-cols-1">
        {pillars.map((pillar) => (
          <Card key={pillar.title} className="min-w-0">
            <CardHeader>
              <IconTile tone={pillar.tone} className="size-control [&_svg]:size-5">
                <pillar.icon />
              </IconTile>
              <CardTitle headingLevel={3}>{pillar.title}</CardTitle>
              <CardDescription>{pillar.description}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto">
              <Link {...linkTo(pillar.route)} variant="inline" className="text-body-sm">
                {pillar.link}
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  )
}

export { Pillars }
