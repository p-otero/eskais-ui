import {
  data,
  defineApp,
  defineBulkAction,
  defineLocale,
  defineNav,
  defineResource,
  defineValues,
  Hidden,
  memoryRouter,
  memoryService,
  MobileSlot,
  MoneyUnits,
  navItem,
  SortDirection,
  TextFormat,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { GlobeIcon, UsersIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { z } from "zod"

import { choice, datetime, number, relation, text } from "@/components/ui/fields"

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

const customerStatus = defineValues({
  active: { label: "Active", tone: "success" },
  blocked: { label: "Blocked", tone: "destructive" },
})

const country = z.object({ id: z.number(), code: z.string().length(2), name: z.string() })
type Country = z.infer<typeof country>

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.number(),
  status: z.enum(customerStatus.values),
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

const countries = defineResource("docs-countries", {
  one: "Country",
  other: "Countries",
  service: memoryService(country, { rows: seedCountries }),
  title: (row) => row.name,
  fields: {
    id: number(),
    code: text({ label: "Code" }),
    name: text({ label: "Name" }),
  },
  can: { create: Hidden, update: Hidden, remove: Hidden },
  icon: GlobeIcon,
  description: (row) => row.code,
})

const firstNames = [
  "Ana",
  "Luis",
  "Marta",
  "Jorge",
  "Lucía",
  "Pablo",
  "Elena",
  "Diego",
  "Sara",
  "Hugo",
  "Irene",
  "Raúl",
]
const lastNames = ["García", "Martín", "López", "Sánchez", "Pérez", "Gómez", "Ruiz", "Díaz", "Moreno", "Álvarez"]
const customerCount = firstNames.length * lastNames.length

const coprimeStep = 7

function personAt(index: number) {
  const pair = (index * coprimeStep) % customerCount
  return { first: firstNames[pair % firstNames.length]!, last: lastNames[Math.floor(pair / firstNames.length)]! }
}

const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

const hour = 3_600_000

const customerService = memoryService(customer, {
  seed: 7,
  count: customerCount,
  latency: [80, 300],
  generate: {
    countryId: (rng) => rng.pick(seedCountries).id,
    name: (_, index) => `${personAt(index).first} ${personAt(index).last}`,
    email: (_, index) => `${plain(personAt(index).first)}.${plain(personAt(index).last)}@example.com`,
    // Spec: the rows load only in the browser, so the server render stays the same; dates follow the reader's clock,
    // from an hour to four weeks back, each row's offset fixed by the seed.
    createdAt: (rng) => new Date(Date.now() - rng.int(1, 28 * 24) * hour).toISOString(),
  },
})

const customers = defineResource("docs-customers", {
  one: "Customer",
  other: "Customers",
  service: customerService,
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({
      label: "Name",
      required: true,
      maxLength: 120,
      sortable: true,
      column: { mobile: MobileSlot.title },
    }),
    email: text({
      label: "Email",
      required: true,
      format: TextFormat.email,
      column: { mobile: MobileSlot.description },
    }),
    countryId: relation(() => countries, {
      label: "Country",
      required: true,
      show: "name",
      load: true,
      filter: true,
      column: false,
    }),
    status: choice(customerStatus, { label: "Status", required: true, filter: true }),
    createdAt: datetime({ label: "Created", readOnly: true, relative: true, sortable: true }),
    updatedAt: data(z.iso.datetime()),
  },
  can: {
    remove: ({ row }) =>
      row?.status === customerStatus.values.active
        ? { allowed: false, reason: "Block the customer before deleting it." }
        : true,
  },
  defaultSort: [{ field: "name", direction: SortDirection.asc }],
  icon: UsersIcon,
  description: (row) => row.email,
  routes: { base: "customers" },
  audit: { createdAt: "createdAt", updatedAt: "updatedAt" },
})

const blockCustomer = defineBulkAction(customers, {
  id: "customers.block",
  label: "Block",
  confirm: { tone: "destructive", title: "Block the customer?", description: "Blocks the customer" },
  can: ({ row }) => row?.status !== customerStatus.values.blocked || { allowed: false, reason: "Already blocked." },
  batch: async (rows, _input, { signal }) => {
    await Promise.all(
      rows.map((row) => customerService.update(row.id, { status: customerStatus.values.blocked }, { signal })),
    )
  },
  success: (_result, { row }) => (row === undefined ? "Customers blocked" : "Customer blocked"),
})

const app = defineApp({
  resources: [countries, customers],
  money: { currency: "EUR", units: MoneyUnits.major },
})
const user = { name: "Ana" }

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
  return (
    <DataLayer client={client} app={app} user={user} router={nav.router} locale={locale}>
      {children(nav)}
    </DataLayer>
  )
}

export { Backoffice, blockCustomer, countries, customers, customerService }
export type { Country, Customer }
