import {
  ActionScope,
  ActionTargetKind,
  ColumnKind,
  createSession,
  defineAction,
  defineLocale,
  defineNav,
  defineResource,
  FilterKind,
  memoryRouter,
  memoryService,
  MobileSlot,
  navItem,
  ResourceAction,
  SortDirection,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { GlobeIcon, UsersIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { z } from "zod"

const locale = defineLocale("en", {
  base: en,
  messages: {
    settings: {
      alerts: {
        title: "Alerts",
        fields: { toasts: "In the app", muted: "Muted", email: "Email", push: "Push" },
        values: { orderDue: "Order overdue", mention: "Mentions", digest: "Weekly digest" },
      },
    },
  },
})

const CustomerStatus = { active: "active", blocked: "blocked" } as const

const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string().meta({ title: "Name" }) })
type Country = z.infer<typeof country>

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Name" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "Country" }),
  status: z.enum(CustomerStatus).meta({ title: "Status" }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
type Customer = z.infer<typeof customer>

const seedCountries: Country[] = [
  { id: 34, code: "ES", name: "Spain" },
  { id: 33, code: "FR", name: "France" },
  { id: 351, code: "PT", name: "Portugal" },
  { id: 49, code: "DE", name: "Germany" },
]

const countries = defineResource<Country>()({
  key: "docs-countries",
  label: { one: "Country", other: "Countries" },
  icon: GlobeIcon,
  schema: country,
  service: memoryService(country, { rows: seedCountries }),
  title: (row) => row.name,
  description: (row) => row.code,
  can: (action) => action === ResourceAction.list || action === ResourceAction.get,
})

const customerService = memoryService(customer, {
  seed: 7,
  count: 120,
  latency: [80, 300],
  generate: { countryId: (rng) => rng.pick(seedCountries).id },
})

const customers = defineResource<Customer>()({
  key: "docs-customers",
  label: { one: "Customer", other: "Customers" },
  icon: UsersIcon,
  schema: customer,
  service: customerService,
  title: (row) => row.name,
  description: (row) => row.email,
  routes: { base: "customers" },
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "email", mobile: MobileSlot.description },
    { key: "status", as: ColumnKind.status, tones: { active: "success", blocked: "destructive" } },
    { key: "createdAt", label: "Created", as: ColumnKind.relativeTime, sortable: true },
  ],
  fields: [{ key: "name" }, { key: "email" }, { key: "countryId", resource: () => countries }, { key: "status" }],
  filters: [
    { key: "status", as: FilterKind.select },
    { key: "countryId", label: "Country", as: FilterKind.resource, resource: () => countries },
  ],
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: "Block the customer before deleting it." }
      : true,
})

const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  label: "Block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: { tone: "destructive", title: "Block the customer?", description: "Blocks the customer" },
  can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Already blocked." } : true),
  run: async (target, _input, { signal }) => {
    const rows =
      target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
    await Promise.all(rows.map((row) => customerService.update(row.id, { status: CustomerStatus.blocked }, { signal })))
  },
  success: (_, count) => (count === 1 ? "Customer blocked" : `${String(count)} customers blocked`),
})

function makeNav(path: string) {
  return defineNav({
    router: memoryRouter(path),
    items: [
      { group: "operations", label: "Operations", items: [navItem(customers, { shortcut: "g c" })] },
      { group: "reference", label: "Reference data", collapsible: true, items: [navItem(countries)] },
    ],
  })
}

function Backoffice({
  path = "/customers",
  children,
}: {
  path?: string
  children: (nav: ReturnType<typeof makeNav>) => ReactNode
}) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  const [nav] = useState(() => makeNav(path))
  const [session] = useState(() => createSession({ user: { name: "Ana" } }))
  return (
    <DataLayer client={client} session={session} router={nav.router} locale={locale}>
      {children(nav)}
    </DataLayer>
  )
}

export { Backoffice, blockCustomer, countries, customers, customerService }
export type { Country, Customer }
