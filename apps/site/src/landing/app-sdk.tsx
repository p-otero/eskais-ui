import { ArrowRightIcon } from "lucide-react"

import { ButtonLink } from "@/components/ui/button-link"
import { Code } from "@/components/ui/code-block"
import { CodeTabs } from "@/components/ui/code-tabs"
import { SectionHeading } from "@/components/ui/section-heading"

import { InstallTabs } from "../docs/install-tabs"
import { shadcnAdd } from "../package-manager"
import { followTo } from "../router"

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

const page = `// /customers, /customers/new, /orders/7, /orders/7/edit… rendered on the server
import { dataLabelsEn } from "@eskais/app-sdk"
import { navPage } from "@eskais/app-sdk/next/server"

import { nav } from "@/admin/resources"
import { AdminScreen } from "@/admin/screen" // "use client": <NavScreen nav={nav} />

const page = navPage(nav, { render: () => <AdminScreen />, labels: dataLabelsEn })

export default page.Page
export const generateMetadata = page.generateMetadata`

const files = [
  { title: "admin/resources.ts", code: resources, language: "ts" },
  { title: "app/(admin)/[[...path]]/page.tsx", code: page, language: "tsx" },
] as const

const points = [
  "Columns, fields and filters come from the Zod schema; override only what differs.",
  "Relations (belongsTo, hasMany, manyToMany, embeds) give typed column paths like customer.email.",
  "One nav manifest drives the sidebar, the command palette, breadcrumbs and the routes.",
  "Permissions, row and bulk actions with confirmation, saved views and CSV import, all operable by agents.",
  "REST, Spring Boot or your own service; TanStack Router, a hash router or the Next.js App Router.",
]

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
            accessibility. Describe resources and navigation once; the resource and nav blocks render lists, forms,
            records and the app shell.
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
          <div>
            <ButtonLink variant="outline" className="group" {...followTo("/docs/app-sdk")}>
              Read the App SDK guide
              <ArrowRightIcon className="transition-transform rtl:-scale-x-100 duration-micro ease-standard group-hover:translate-x-0.5" />
            </ButtonLink>
          </div>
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
