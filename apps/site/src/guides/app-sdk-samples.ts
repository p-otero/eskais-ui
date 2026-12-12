import { shadcnRegistryAdd } from "../package-manager"

export const install = `echo "save-exact=true" >> .npmrc
${shadcnRegistryAdd("npm")}
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
npm install zod`

export const resource = `import { ColumnKind, defineResource, FilterKind, memoryService, MobileSlot, ResourceAction } from "@eskais/app-sdk"
import { z } from "zod"

export const CustomerStatus = { active: "active", blocked: "blocked" } as const

const customer = z.object({
  id: z.number(),
  name: z.string().min(1).max(120).meta({ title: "Name" }),
  email: z.email().meta({ title: "Email" }),
  status: z.enum(CustomerStatus),
  createdAt: z.iso.datetime(),
})

export const customers = defineResource<z.infer<typeof customer>>()({
  key: "customers", // its name and field labels come from the locale's resources.customers
  schema: customer,
  service: import.meta.env.DEV ? memoryService(customer, { seed: 7, count: 300 }) : restService("/api/customers"),
  title: (c) => c.name,
  columns: [
    { key: "name", sortable: true, mobile: MobileSlot.title },
    { key: "status", as: ColumnKind.status, tones: { [CustomerStatus.active]: Tone.success, [CustomerStatus.blocked]: Tone.destructive } },
  ],
  filters: [{ key: "status", as: FilterKind.select }],
  can: (action, row) =>
    action === ResourceAction.remove && row?.status === CustomerStatus.active
      ? { allowed: false, reason: "Block the customer first." }
      : true,
})`

export const screen = `import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale, hashRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { createDataClient } from "@/components/ui/server-data"
import { ResourcePage } from "@/components/ui/resource-page"

const locale = defineLocale("en", { base: en, messages: { resources: { customers: { one: "Customer", other: "Customers" } } } })

<DataLayer client={createDataClient()} router={hashRouter()} locale={locale}>
  <ResourcePage resource={customers} />
</DataLayer>`

export const nav = `import { count, defineNav, localPreferences, navItem, tanstackRouter } from "@eskais/app-sdk"
import { tanstackRoutes } from "@/components/ui/resource-routes"

export const nav = defineNav({
  router: tanstackRouter(() => router), // the router is created from nav.routes() below
  session,
  preferences: localPreferences("backoffice"),
  routes: tanstackRoutes({ parent: () => rootRoute, client }),
  items: [
    { group: "operations", label: "Operations", items: [
      navItem(customers, { shortcut: "g c" }),
      navItem(orders, { badge: count(orders, { status: OrderStatus.pending }) }),
    ] },
  ],
})

const routeTree = rootRoute.addChildren([...nav.routes()]) // /customers, /customers/new, /customers/$id, /customers/$id/edit
const router = createRouter({ routeTree })`

export const nextPage = `// app/(admin)/[[...path]]/page.tsx: a server component
import { navPage } from "@eskais/app-sdk/next/server"

import { backend } from "@/admin/backend" // services that call the database on the server
import { nav } from "@/admin/nav" // defineNav({ items }) with no router: it loads on the server too
import { AdminScreen } from "@/admin/screen" // "use client": <NavScreen nav={nav} />
import { getSession } from "@/admin/session"

const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  services: backend,
  locale, // or a function of the request: see Languages
})

export default page.Page
export const generateMetadata = page.generateMetadata`

export const nextSessionCode = `// admin/session.ts
import { createSession } from "@eskais/app-sdk"
import { nextSession } from "@eskais/app-sdk/next/server"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library
  return user ? createSession({ user, can: canFor(user.role) }) : undefined
})`

export const nextProviders = `// admin/providers.tsx: app/(admin)/layout.tsx reads the session and renders it with the user
"use client"
import { createSession } from "@eskais/app-sdk"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

function AdminShell({ children }) {
  const routed = useRoutedNav(nav) // the manifest over the DataLayer's router
  return (
    <NavShell nav={routed} documentTitle={false}>
      <NavBreadcrumb nav={routed} />
      {children}
    </NavShell>
  )
}

export function AdminProviders({ user, children }) {
  const router = useNextRouter()
  const [client] = useState(() => createDataClient())
  const session = useMemo(() => createSession({ user, can: canFor(user.role) }), [user])
  return (
    <DataLayer client={client} session={session} router={router} locale={locale}>
      <AdminShell>{children}</AdminShell>
    </DataLayer>
  )
}`

export const nextHandler = `// app/api/customers/[[...id]]/route.ts
import { resourceHandler } from "@eskais/app-sdk/next/server"

export const { GET, POST, PATCH, PUT, DELETE } = resourceHandler(customers, {
  service: backend.customers,
  session: getSession,
})

// customers.ts, shared: in the browser the resource calls that route
service: restService("/api/customers")`

export const action = `export const blockCustomer = defineAction<Customer>({
  id: "customers.block",
  label: "Block",
  resource: customers,
  scope: [ActionScope.row, ActionScope.bulk],
  confirm: { tone: Tone.destructive, description: "Blocks the customer" },
  can: (c) => (c?.status === CustomerStatus.blocked ? { allowed: false, reason: "Already blocked." } : true),
  run: (target, _input, { signal }) => api.block(idsOf(target), { signal }),
  optimistic: (c) => ({ ...c, status: CustomerStatus.blocked }),
})

<ResourcePage resource={customers} rowActions={[blockCustomer]} bulkActions={[blockCustomer]} />`

export const backends = `import { springService } from "@eskais/app-sdk"

// ?page=0&size=25&sort=name,asc&sort=id,desc; reads Page, PagedModel ({ page: { … } }) or Slice (slice: true)
const service = springService<Customer, number>("/api/customers", {
  springFilter: true, // ?filter=status in ['active'] and createdAt >: '2026-01-01'
  version: { read: VersionRead.etag, send: VersionSend.ifMatch },
})
// ProblemDetail (RFC 9457) and Bean Validation errors become ServiceErrors with field errors`

export const contract = `npx app-sdk openapi --out openapi.json   # reads src/app.ts, or --app src/admin/app.ts`

export const contractEndpoints = `export const app = defineApp({
  resources: [customers, orders],
  nav,
  permissions,
  i18n: appLocales,
  endpoints: { session: true, views: true, approvals: "/v1/approvals" }, // its default path, or yours
})`

export const session = `import { betterAuthSession, betterAuthServerSession } from "@eskais/app-sdk"
import { useBetterAuthSession } from "@eskais/app-sdk/react"
import { admin, support } from "./permissions" // roles from Better Auth's access control

const options = { roles: { admin, support }, signedOut: "Sign in first." }

function App() {
  const session = useBetterAuthSession(authClient.useSession(), options)
  return <DataLayer session={session} locale={locale}>…</DataLayer>
}

// on the server
const session = await betterAuthServerSession(auth, request.headers, options)
session.can("customers.block") // asks the roles for { customers: ["block"] }`

export const more = `export const customers = defineResource<Customer>()({
  // …
  shortcuts: { list: "g c", create: "n" }, // navItem(customers) goes with g c; n opens New on its page
  fields: [
    { key: "segmentId", resource: () => segments, create: true }, // "Create “x”" in the combobox
    { key: "startsAt" }, // z.iso.datetime(): a date and time picker
    { key: "color", as: FieldKind.color },
  ],
})

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email" },
  mode: ImportMode.upsert,
  key: "email",
})

<ResourcePage resource={customers} importer={customerImport} />`

export const relations = `export const orders = defineResource<Order>()({
  key: "orders",
  // …
  relations: {
    customer: belongsTo(() => customers, { key: "customerId" }),
    lines: hasMany(() => orderLines, { foreignKey: "orderId", mode: RowsMode.inline }),
    tags: manyToMany(() => tags, { key: "tagIds" }),
    shipping: embeds(address), // a subdocument stored in the record
  },
  columns: [{ key: "number" }, { key: "customer" }, { key: "customer.country.name" }, { key: "tags" }],
})

export const customers = defineResource<Customer>()({
  // …
  relations: {
    country: belongsTo(() => countries, { key: "countryId", snapshot: ["name"] }),
    orders: hasMany("orders", { foreignKey: "customerId" }), // by key: the two point at each other
  },
})`

export const messagesJson = `{
  "resources": {
    "orders": {
      "one": "Pedido",
      "other": "Pedidos",
      "fields": { "number": "Número", "placedAt": "Fecha", "shipping": { "label": "Envío", "city": "Ciudad" } },
      "values": { "status": { "pending": "Pendiente", "paid": "Pagado" } },
      "actions": { "cancel": "Cancelar pedido" }
    },
    "order-lines": { "one": "Línea", "other": "Líneas", "gender": "f" }
  },
  "orders": {
    "onlyPending": "Solo se cancelan pedidos pendientes.",
    "cancelled": "{count, plural, one {Pedido cancelado} other {# pedidos cancelados}}"
  }
}`

export const shippedJson = `{
  "create": "{gender, select, f {Nueva {one}} other {Nuevo {one}}}",
  "importRows": "Importar {count} {count, plural, one {fila} other {filas}}",
  "controls": { "date": { "clear": "Borrar la fecha" } }
}`

export const plainLocale = `import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale, msg } from "@eskais/app-sdk"

import mine from "./messages/es.json"

// A key you leave out comes from base: a new release's keys never break the app.
export const locale = defineLocale("es", { base: es, messages: mine })

export const cancelOrder = defineAction<Order>({
  id: "orders.cancel", // its label: resources.orders.actions.cancel
  resource: orders,
  can: (o) => (o?.status === OrderStatus.pending ? true : { allowed: false, reason: msg("orders.onlyPending") }),
  success: msg("orders.cancelled"), // given { count }
  run: (target, _input, ctx) => api.cancel(target, ctx),
})

<DataLayer client={client} router={router} locale={locale}>…</DataLayer>`

export const nextIntl = `// i18n/request.ts: App SDK's catalog under the "eskais" namespace, yours over it
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { getRequestConfig } from "next-intl/server"

const shipped = { en, es }

export default getRequestConfig(async () => {
  const locale = (await cookies()).get("locale")?.value === "en" ? "en" : "es"
  const mine = (await import(\`../messages/\${locale}.json\`)).default
  return { locale, messages: { ...mine, eskais: { ...shipped[locale], ...mine.eskais } } }
})

// admin/providers.tsx ("use client")
const t = useTranslations("eskais")
const code = useLocale()
const locale = useMemo(() => fromNextIntl(t, { locale: code }), [t, code])
<DataLayer router={router} session={session} locale={locale}>…</DataLayer>

// app/(admin)/[[...path]]/page.tsx: the titles in the request's language
const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  locale: async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() }),
})`

export const strictLocale = `// Every message, and each resource's name, fields and enum values, required by type
export const locale = defineLocale.strict("es", {
  resources: [orders, customers],
  messages: { ...es, resources: { orders: { one: "Pedido", other: "Pedidos", fields: { … }, values: { … } } } },
})`

export const thirdPartyResource = `import { defineResource, readOnlyService, PagePositionKind } from "@eskais/app-sdk"

// A carrier's shipments as a resource: list and read, no writes. New, Edit and Delete don't
// show, and an agent's create fails with "create isn't available: this resource is read-only."
export const shipments = defineResource<Shipment>()({
  key: "shipments",
  service: readOnlyService({
    capabilities: { position: PagePositionKind.cursor },
    async list(query, { signal }) {
      const page = await carrierApi.shipments({ limit: query.size, after: cursorOf(query) }, { signal })
      return { items: page.items, hasMore: page.hasMore, nextCursor: page.items.at(-1)?.id ?? null }
    },
    get: (id, { signal }) => carrierApi.shipment(id, { signal }),
  }),
  title: (shipment) => shipment.trackingNumber,
})`

export const thirdPartyAction = `export const createLabel = defineAction<Order>({
  id: "orders.createLabel",
  resource: orders,
  can: (order) => (order?.status === OrderStatus.paid ? true : { allowed: false, reason: msg("orders.notPaid") }),
  run: async (target, _input, { signal }) => {
    for (const order of rowsOf(target)) await carrierApi.createLabel(order.id, order.shipping, { signal })
  },
  invalidates: () => [shipments], // the order refreshes, and the shipments list with it
})`

export const thirdPartyTab = `export const customers = defineResource<Customer>()({
  key: "customers",
  // …
  detail: {
    tabs: [{ id: "tickets", content: (customer) => <SupportTickets email={customer.email} /> }], // /customers/7/tickets
    sections: [{ id: "billing", content: (customer) => <BillingSummary customerId={customer.id} /> }],
    aside: (customer) => <CustomerHealth customer={customer} />,
  },
})

function SupportTickets({ email }: { email: string }) {
  const { data } = useQuery({ queryKey: ["tickets", email], queryFn: ({ signal }) => helpdesk.search(email, { signal }) })
  return <List items={data ?? []} />
}`

export const customPage = `export const nav = defineNav({
  items: [
    navItem(orders),
    { id: "reports", label: msg("nav.reports"), icon: ChartIcon, to: "/reports", can: "reports.read" },
  ],
})

// TanStack Router: a route of its own beside the resources'
const routeTree = rootRoute.addChildren([...nav.routes(), createRoute({ getParentRoute: () => rootRoute, path: "/reports", component: Reports })])
// Next.js: app/(admin)/reports/page.tsx wins over the catch-all

// Or replace one screen of a resource and keep the rest
export const orders = defineResource<Order>()({
  key: "orders",
  routes: { create: { segment: "nuevo", screen: OrderWizard }, detail: OrderPage },
})`

export const i18nCheckCode = `npx app-sdk i18n check
npx app-sdk i18n check --messages src/messages --src src --max-action-words 3 --json`
