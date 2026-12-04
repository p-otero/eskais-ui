import { ArrowRightIcon } from "lucide-react"

import { ButtonLink } from "@/components/ui/button-link"
import { Code } from "@/components/ui/code-block"
import { CodeTabs } from "@/components/ui/code-tabs"
import { Link } from "@/components/ui/link"
import { SectionHeading } from "@/components/ui/section-heading"

import { InstallTabs } from "../docs/install-tabs"
import { guides } from "../guides/meta"
import { shadcnAdd } from "../package-manager"
import { followTo, linkTo } from "../router"

const resources = `import { belongsTo, defineNav, defineResource, navItem, restService } from "@eskais/app-sdk"
import { z } from "zod"

const customer = z.object({ id: z.number(), name: z.string(), email: z.email() })
const order = z.object({ id: z.number(), number: z.string(), customerId: z.number(), total: z.number() })

export const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: restService("/api/customers"),
  title: (c) => c.name,
})

export const orders = defineResource<z.infer<typeof order>>()({
  key: "orders",
  label: { one: "Order", other: "Orders" },
  schema: order,
  service: restService("/api/orders"),
  title: (o) => o.number,
  relations: { customer: belongsTo(() => customers, { key: "customerId" }) },
  columns: [{ key: "number" }, { key: "customer" }, { key: "customer.email" }, { key: "total" }],
})

export const nav = defineNav({ items: [navItem(customers), navItem(orders)] })`

const actions = `import { ActionScope, defineAction, msg } from "@eskais/app-sdk"

import { orders } from "./resources"

export const markPaid = defineAction<Order>({
  id: "orders.markPaid",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: "write", // your permissions' own operation
  can: (order) => !order || order.status === "pending" || { allowed: false, reason: msg("orders.onlyPending") },
  run: (target, _input, context) => api.markPaid(idsOf(target), context),
  optimistic: (order) => ({ ...order, status: "paid" }), // shows at once, goes back on failure
  success: msg("orders.markedPaid"),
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
  "Resources from a Zod schema over REST, Spring or your own service: tables, forms, records and typed relations.",
  "Row, bulk and global actions with confirmation, undo and optimistic updates; errors by reason, with retries.",
  "Permissions in your own words and one nav manifest for the sidebar, palette, breadcrumbs and shortcuts.",
  "Drafts that survive a reload, multi-step flows, capabilities that say why, and versioned consent.",
  "Uploads with progress, CSV and Excel import and export, background jobs and live data.",
  "Idle sign-out, typed settings and URL state, ICU catalogs and formatting, and the Next.js App Router.",
  "Every screen operable by agents, refusing with the same reason a person reads.",
]

const areas = guides.filter((guide) => guide.slug.startsWith("app-sdk-") && guide.slug !== "app-sdk-demo")

function AppSdk() {
  return (
    <section aria-labelledby="app-sdk-title" className="flex flex-col gap-section py-section">
      <SectionHeading
        headingId="app-sdk-title"
        eyebrow="App SDK"
        title="Declare your data. Get the screens."
        description={
          <>
            <Code>@eskais/app-sdk</Code> is a declarative layer over Eskais UI, the way UI SDK is a layer for
            accessibility. Describe resources, actions, permissions and navigation once; the resource and nav blocks
            render lists, forms, records and the app shell, and the demo app shows a whole back office built that way.
          </>
        }
      />
      <div className="grid grid-cols-5 items-start gap-section max-lg:grid-cols-1">
        <div className="col-span-2 flex min-w-0 flex-col gap-group max-lg:col-span-1">
          <ul className="flex flex-col gap-items text-body text-muted-foreground">
            {points.map((point) => (
              <li key={point} className="flex gap-inline">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                {point}
              </li>
            ))}
          </ul>
          <InstallTabs
            aria-label="Package manager for App SDK"
            command={(manager) =>
              `${manager.install} @eskais/app-sdk @tanstack/react-query zod\n${shadcnAdd(manager.name, "@eskais/resource-page @eskais/nav-shell @eskais/nav-screen")}`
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
                  <Link {...linkTo(`/docs/${area.slug}`)}>{area.title}</Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <CodeTabs
          aria-label="App SDK example files"
          files={files}
          maxHeight="32rem"
          className="col-span-3 max-lg:col-span-1"
        />
      </div>
    </section>
  )
}

export { AppSdk }
