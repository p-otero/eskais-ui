import { ArrowRightIcon } from "lucide-react"
import { lazy, type ComponentType, type LazyExoticComponent } from "react"

import { ButtonLink } from "@/components/ui/button-link"
import { Code } from "@/components/ui/code-block"
import { CodeTabs } from "@/components/ui/code-tabs"
import { Link } from "@/components/ui/link"
import { ScrollArea, ScrollAreaScrollbar, ScrollAreaViewport } from "@/components/ui/scroll-area"
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs"

import { InstallTabs } from "../docs/install-tabs"
import { guides } from "../guides/meta"
import { shadcnAddWithRegistry } from "../package-manager"
import { followTo, linkTo } from "../router"
import { actionsCode, appCode, ordersCode, valuesCode } from "./app-sdk-samples"
import { Deferred } from "./deferred"
import { LandingSection } from "./landing-section"
import { PreviewScope } from "./preview-scope"

const files = [
  { title: "orders.ts", code: ordersCode, language: "ts" },
  { title: "values.ts", code: valuesCode, language: "ts" },
  { title: "actions.ts", code: actionsCode, language: "ts" },
  { title: "app.tsx", code: appCode, language: "tsx" },
] as const

const points = [
  "One list of fields gives the table, the form, the filters and the record, over REST, Spring or your own service.",
  "One rule says who may, from the permissions your backend sends. An agent hears the same reason a person reads.",
  "Actions on one row or many, with confirmation, undo and optimistic updates.",
  "One nav for the sidebar, the palette, the breadcrumbs and the shortcuts.",
]

const OrdersTable = lazy(() => import("./orders-table"))
const ResourceFormDemo = lazy(() => import("../examples/resource-form"))
const ResourceCalendarDemo = lazy(() => import("../examples/resource-calendar"))

function LivePreview({ demo: Demo }: { demo: LazyExoticComponent<ComponentType> }) {
  return (
    <Deferred className="h-136 rounded-surface border bg-card">
      <ScrollArea className="size-full">
        <ScrollAreaViewport className="p-inset-surface">
          <Demo />
        </ScrollAreaViewport>
        <ScrollAreaScrollbar data-agent-hidden="" />
        <ScrollAreaScrollbar orientation="horizontal" data-agent-hidden="" />
      </ScrollArea>
    </Deferred>
  )
}

const previews = [
  { value: "table", label: "Table", demo: OrdersTable },
  { value: "form", label: "Form", demo: ResourceFormDemo },
  { value: "calendar", label: "Calendar", demo: ResourceCalendarDemo },
] as const

function Preview() {
  return (
    <Tabs defaultValue="table" className="flex min-w-0 flex-col gap-items">
      <TabsList aria-label="App SDK preview" className="w-fit">
        <TabsIndicator />
        {previews.map(({ value, label }) => (
          <TabsTab key={value} value={value}>
            {label}
          </TabsTab>
        ))}
      </TabsList>
      {previews.map(({ value, demo }) => (
        <TabsPanel key={value} value={value}>
          <PreviewScope>
            <LivePreview demo={demo} />
          </PreviewScope>
        </TabsPanel>
      ))}
    </Tabs>
  )
}

const areas = guides.filter((guide) => guide.slug.startsWith("app-sdk-") && guide.slug !== "app-sdk-demo")

function AppSdk() {
  return (
    <LandingSection
      id="app-sdk"
      number={2}
      chapter="App SDK"
      title="Declare your data. Get the screens."
      description={
        <>
          Write each field once. <Code>@eskais/app-sdk</Code> draws its table, form, calendar and record page, wired to
          your API. The live screens here run on an in-memory service.
        </>
      }
    >
      <div className="grid grid-cols-5 items-start gap-section max-lg:grid-cols-1">
        <CodeTabs
          aria-label="App SDK example files"
          files={files}
          maxHeight="34rem"
          className="col-span-2 max-lg:col-span-1"
        />
        <div className="col-span-3 min-w-0 max-lg:col-span-1">
          <Preview />
        </div>
      </div>
      <div className="grid grid-cols-5 items-start gap-section max-lg:grid-cols-1">
        <ul className="col-span-2 flex flex-col gap-items text-body text-muted-foreground max-lg:col-span-1">
          {points.map((point) => (
            <li key={point} className="flex gap-inline">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
              {point}
            </li>
          ))}
        </ul>
        <div className="col-span-3 flex min-w-0 flex-col gap-group max-lg:col-span-1">
          <InstallTabs
            wrap
            aria-label="Package manager for App SDK"
            command={(manager) =>
              shadcnAddWithRegistry(manager.name, "@eskais/resource-page @eskais/nav-shell @eskais/nav-screen")
            }
          />
          <div className="flex flex-wrap gap-items">
            <ButtonLink className="group" {...followTo("/docs/app-sdk-demo")}>
              Open the demo app
              <ArrowRightIcon className="transition-transform rtl:-scale-x-100 duration-micro ease-standard group-hover:translate-x-0.5" />
            </ButtonLink>
            <ButtonLink variant="outline" {...followTo("/docs/app-sdk")}>
              Read the App SDK guide
            </ButtonLink>
          </div>
          <nav aria-label="App SDK guides by area">
            <ul className="flex flex-wrap gap-x-group gap-y-inline text-body-sm">
              {areas.map((area) => (
                <li key={area.slug}>
                  <Link
                    {...linkTo(`/docs/${area.slug}`)}
                    variant="plain"
                    className="text-foreground underline decoration-border hover:decoration-foreground"
                  >
                    {area.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </LandingSection>
  )
}

export { AppSdk }
