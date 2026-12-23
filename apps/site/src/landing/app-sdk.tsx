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
import { Deferred } from "./deferred"
import { LandingSection } from "./landing-section"
import { PreviewScope } from "./preview-scope"

const resources = `import { data, defineNav, defineResource, navItem, restService, TextFormat } from "@eskais/app-sdk"

import { money, number, relation, text } from "@/components/ui/fields"

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService("/api/customers"),
  title: (customer) => customer.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true }),
    email: text({ label: "Email", format: TextFormat.email, required: true }),
  },
})

export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (order) => order.number,
  fields: {
    id: number(),
    number: text({ label: "Number", required: true }),
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", required: true }),
    total: money({ label: "Total", sortable: true, filter: true }),
  },
})

export const nav = defineNav({ items: [navItem(customers), navItem(orders)] })`

const actions = `import { defineBulkAction } from "@eskais/app-sdk"

import { orders } from "./resources"

export const markPaid = defineBulkAction(orders, {
  id: "orders.markPaid",
  label: "Mark as paid",
  // a permission GET /me sends, then the row's own condition
  can: ({ has, row }) => has(Permission.write) && (row?.status !== "paid" || { allowed: false, reason: "It's paid already." }),
  batch: (rows, _input, context) => api.markPaid(rows.map((order) => order.id), context),
  optimistic: (order) => ({ ...order, status: "paid" }), // shows at once, goes back on failure
  success: "{count, plural, one {Order marked as paid} other {# orders marked as paid}}",
})`

const page = `// /customers, /customers/new, /orders/7, /orders/7/edit… rendered on the server
import { navPage } from "@eskais/app-sdk/next/server"

import { locale } from "@/admin/locale"
import { nav } from "@/admin/resources"
import { AdminScreen } from "@/admin/screen" // "use client": <NavScreen nav={nav} />

const page = navPage(nav, { render: () => <AdminScreen />, locale })

export default page.Page
export const generateMetadata = page.generateMetadata`

const files = [
  { title: "admin/resources.ts", code: resources, language: "ts" },
  { title: "admin/actions.ts", code: actions, language: "ts" },
  { title: "app/(admin)/[[...path]]/page.tsx", code: page, language: "tsx" },
] as const

const points = [
  "Resources from one list of fields, over REST, Spring or your own service: tables, forms, records and typed relations.",
  "Row, bulk and global actions with confirmation, undo and optimistic updates; errors by reason, with retries.",
  "Permissions in your own words and one nav manifest for the sidebar, palette, breadcrumbs and shortcuts.",
  "Every screen operable by agents, refusing with the same reason a person reads.",
]

const ResourceTableDemo = lazy(() => import("../examples/resource-table"))
const ResourceFormDemo = lazy(() => import("../examples/resource-form"))

function LivePreview({ demo: Demo }: { demo: LazyExoticComponent<ComponentType> }) {
  return (
    <Deferred className="h-128 rounded-surface border bg-card">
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

function Preview() {
  return (
    <Tabs defaultValue="table" className="col-span-3 flex min-w-0 flex-col gap-items max-lg:col-span-1">
      <TabsList aria-label="App SDK preview" className="w-fit">
        <TabsIndicator />
        <TabsTab value="table">Table</TabsTab>
        <TabsTab value="form">Form</TabsTab>
        <TabsTab value="code">Code</TabsTab>
      </TabsList>
      <TabsPanel value="table">
        <PreviewScope>
          <LivePreview demo={ResourceTableDemo} />
        </PreviewScope>
      </TabsPanel>
      <TabsPanel value="form">
        <PreviewScope>
          <LivePreview demo={ResourceFormDemo} />
        </PreviewScope>
      </TabsPanel>
      <TabsPanel value="code">
        <CodeTabs aria-label="App SDK example files" files={files} maxHeight="32rem" />
      </TabsPanel>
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
          Describe a resource once. Get its table, form and detail page, wired to your API. <Code>@eskais/app-sdk</Code>{" "}
          adds actions, permissions and navigation; the live table and form here run on an in-memory service.
        </>
      }
    >
      <div className="grid grid-cols-5 items-start gap-section max-lg:grid-cols-1">
        <div className="col-span-2 flex min-w-0 flex-col gap-group max-lg:col-span-1">
          <ul className="flex flex-col gap-items text-body text-muted-foreground">
            {points.map((point) => (
              <li key={point} className="flex gap-inline">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground" aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
          <InstallTabs
            wrap
            aria-label="Package manager for App SDK"
            command={(manager) =>
              `${shadcnAddWithRegistry(manager.name, "@eskais/resource-page @eskais/nav-shell @eskais/nav-screen")}\n${manager.install} zod`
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
        <Preview />
      </div>
    </LandingSection>
  )
}

export { AppSdk }
