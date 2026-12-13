import { ArrowRightIcon, CopyIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { ButtonLink } from "@/components/ui/button-link"
import { Label } from "@/components/ui/label"
import { Link } from "@/components/ui/link"
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@/components/ui/segmented-control"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@/components/ui/slider"
import { StatusPill, type StatusTone } from "@/components/ui/status-pill"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"
import { ThemedImage } from "@/components/ui/themed-image"

import tsxDark from "../guides/mockups/tsx-dark-480.webp"
import tsxLight from "../guides/mockups/tsx-light-480.webp"
import { followTo, linkTo } from "../router"
import { PreviewScope } from "./preview-scope"
import { copySetupPrompt, installHash, openInstall } from "./quick-start"
import { sectionNumber } from "./landing-section"

const radii = [
  { value: "none", label: "None" },
  { value: "md", label: "Md" },
  { value: "full", label: "Full" },
] as const

type Radius = (typeof radii)[number]["value"]

function ControlsPreview() {
  const [radius, setRadius] = useState<Radius>("md")
  return (
    <PreviewScope data-radius={radius} className="flex flex-wrap items-center gap-x-group gap-y-items">
      <SegmentedControl<Radius>
        aria-label="Corner radius of these controls"
        value={radius}
        onValueChange={(next) => next && setRadius(next)}
      >
        <SegmentedControlIndicator className="bg-background" />
        {radii.map((option) => (
          <SegmentedControlItem
            key={option.value}
            value={option.value}
            className="data-checked:text-foreground data-checked:hover:text-foreground"
          >
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <Label className="gap-inline">
        <Switch />
        Notify
      </Label>
      <Slider defaultValue={40} className="w-24">
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label="Volume" />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </PreviewScope>
  )
}

const customers: { name: string; status: string; tone: StatusTone; date: string; label: string }[] = [
  { name: "Northwind", status: "Active", tone: "success", date: "2026-11-28", label: "Nov 28" },
  { name: "Contoso", status: "Trial", tone: "info", date: "2026-11-21", label: "Nov 21" },
  { name: "Fabrikam", status: "Paused", tone: "neutral", date: "2026-11-09", label: "Nov 9" },
]

function TablePreview() {
  return (
    <Table aria-label="Customers, from a resource" className="text-body-sm">
      <TableBody>
        {customers.map((customer) => (
          <TableRow key={customer.name}>
            <TableCell className="font-medium">{customer.name}</TableCell>
            <TableCell>
              <StatusPill tone={customer.tone} dot>
                {customer.status}
              </StatusPill>
            </TableCell>
            <TableCell className="text-end text-muted-foreground tabular-nums">
              <time dateTime={customer.date}>{customer.label}</time>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

// Perf: the hidden scheme's image is lazy and display: none, so the browser fetches only the one the page shows.
function MockupPreview() {
  return (
    <ThemedImage
      src={tsxLight}
      srcDark={tsxDark}
      alt="A mockup of an API keys screen, built from the project's own components."
      width={480}
      height={183}
      loading="lazy"
      decoding="async"
      fetchPriority="low"
      className="h-auto w-44 rounded-control border bg-card"
    />
  )
}

const contents: { anchor: string; path: string; title: string; text: string; preview: ReactNode }[] = [
  {
    anchor: "#components",
    path: "/docs/components",
    title: "Components",
    text: "Each control is a UI SDK part an agent can name. These three restyle by token.",
    preview: <ControlsPreview />,
  },
  {
    anchor: "#app-sdk",
    path: "/docs/app-sdk",
    title: "App SDK",
    text: "Turn a resource into a table, a form and a detail page that read and write your data.",
    preview: <TablePreview />,
  },
  {
    anchor: "#mockups",
    path: "/docs/mockups",
    title: "Mockups",
    text: "Sketch a screen with your own components and review it before it's built.",
    preview: <MockupPreview />,
  },
]

function SiteHero() {
  return (
    <section aria-labelledby="hero-title" className="flex flex-col gap-group pt-section">
      <h1 id="hero-title" data-slot="landing-hero-title" className="max-w-6xl text-balance">
        React components that people and their agents operate together.
      </h1>
      <div className="grid grid-cols-12 gap-section border-t border-input-strong pt-group max-lg:grid-cols-1">
        <div className="col-span-5 flex flex-col gap-group max-lg:col-span-1">
          <p className="text-body text-pretty text-muted-foreground md:text-lg/7">
            Accessible React components on{" "}
            <Link
              href="https://ui-sdk.dev"
              external
              variant="plain"
              className="text-foreground underline decoration-border hover:decoration-foreground"
            >
              Vercel UI SDK
            </Link>
            , added with shadcn and yours to change. Agents use them by name; anything destructive waits for a person.
          </p>
          <div className="flex flex-wrap gap-items narrow:flex-col">
            <Button size="lg" onClick={copySetupPrompt} className="narrow:w-full">
              <CopyIcon />
              Copy setup prompt
            </Button>
            <ButtonLink size="lg" variant="outline" className="narrow:w-full" {...followTo("/docs/components")}>
              Browse components
            </ButtonLink>
          </div>
          <Link
            href={installHash}
            onClick={openInstall}
            variant="plain"
            className="inline-flex w-fit items-center gap-inline text-body-sm text-foreground underline decoration-border hover:decoration-foreground"
          >
            Install by hand
            <ArrowRightIcon className="size-3.5 rtl:-scale-x-100" />
          </Link>
        </div>
        <ol className="col-span-7 flex flex-col max-lg:col-span-1">
          {contents.map((entry, index) => (
            <li
              key={entry.path}
              className="grid min-h-20 grid-cols-12 items-start gap-x-group gap-y-items border-b py-group first:pt-0 narrow:grid-cols-1"
            >
              <span className="col-span-1 flex h-8 items-center font-mono text-caption text-muted-foreground tabular-nums narrow:h-auto">
                {sectionNumber(index + 1)}
              </span>
              <div className="col-span-5 flex flex-col gap-inline narrow:col-span-1">
                <div className="flex flex-wrap items-baseline gap-x-group">
                  <Link href={entry.anchor} variant="plain" className="w-fit text-2xl tracking-tight hover:underline">
                    {entry.title}
                  </Link>
                  <Link
                    {...linkTo(entry.path)}
                    variant="plain"
                    className="inline-flex items-center gap-inline text-body-sm text-muted-foreground underline decoration-border hover:text-foreground hover:decoration-foreground"
                    aria-label={`${entry.title} docs`}
                  >
                    Docs
                    <ArrowRightIcon className="size-3.5 rtl:-scale-x-100" />
                  </Link>
                </div>
                <p className="text-body-sm text-muted-foreground">{entry.text}</p>
              </div>
              <div className="col-span-6 flex min-w-0 justify-end self-center narrow:col-span-1 narrow:justify-start">
                {entry.preview}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

export { SiteHero }
