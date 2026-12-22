import { shadcnRegistryAdd } from "../package-manager"
import { shadcn } from "../release"

export const install = `echo "save-exact=true" >> .npmrc
${shadcnRegistryAdd("npm")}
npx ${shadcn} add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb
npm install zod`

export const resource = `import { data, defineResource, defineValues, restService, TextFormat } from "@eskais/app-sdk"

import { choice, datetime, money, number, text } from "@/components/ui/fields"
import { Tone } from "@/lib/tone"

export const customerStatus = defineValues({
  active: { label: "Active", tone: Tone.success },
  blocked: { label: "Blocked", tone: Tone.destructive },
})

export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: restService("/api/customers"),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, maxLength: 120, sortable: true }),
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    status: choice(customerStatus, { label: "Status", filter: true }),
    balance: money({ label: "Balance", readOnly: true }),
    createdAt: datetime({ label: "Since", relative: true, readOnly: true }),
  },
  can: {
    remove: ({ row }) =>
      row?.status !== customerStatus.values.active || { allowed: false, reason: "Block the customer first." },
  },
})`

export const rowTypes = `import type { CreateInput, ListFilter, Row } from "@eskais/app-sdk"

export type Customer = Row<typeof customers> // what the backend sends
export const draft: CreateInput<typeof customers> = { name: "Ada", email: "ada@example.com" } // no balance: it's read-only
export const blocked: ListFilter<typeof customers> = { status: customerStatus.values.blocked }`

export const mistake = `filter={{ staus: "blocked" }}
// Object literal may only specify known properties, and 'staus' does not exist in type 'FieldsFilter<…>'.

status: choice(customerStatus, { label: "Status" }) … status: "vip"
// Type '"vip"' is not assignable to type '"active" | "blocked"'.`

export const screen = `import en from "@eskais/app-sdk/locales/en.json"
import { defineApp, defineLocale, hashRouter, MoneyUnits } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { ResourcePage } from "@/components/ui/resource-page"

export const app = defineApp({
  resources: [customers],
  locales: [defineLocale("en", { base: en })],
  money: { currency: "EUR", units: MoneyUnits.minor }, // the backend sends cents
})

const router = hashRouter()

<DataLayer app={app} router={router}>
  <ResourcePage resource={customers} />
</DataLayer>`

export const askFor = `<ResourcePage
  resource={customers}
  exporter // an Export button, in CSV
  columnMenu // people choose the columns
  savedViews // and keep a filter and a sort with a name
  rowActions={[blockCustomer, ResourceAction.update]} // a menu in each row
  bulkActions={[blockCustomer]} // checkboxes, and a bar over the selection
/>`

export const nav = `import { count, defineNav, navItem, tanstackRouter } from "@eskais/app-sdk"
import { localPreferences } from "@eskais/app-sdk/settings"
import { tanstackRoutes } from "@/components/ui/resource-routes"

export const nav = defineNav({
  router: tanstackRouter(() => router), // the router is created from nav.routes() below
  preferences: localPreferences("backoffice"),
  routes: tanstackRoutes({ parent: () => rootRoute, client }),
  items: [
    { group: "operations", label: "Operations", items: [
      navItem(customers, { shortcut: "g c" }),
      navItem(orders, { badge: count(orders, { status: orderStatus.values.pending }) }),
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
import { nextSession } from "@eskais/app-sdk/next/server"

export const getSession = nextSession(async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library, with the user's permissions
  return user ? app.as(user) : undefined
})`

export const nextProviders = `// admin/providers.tsx: app/(admin)/layout.tsx reads the session and renders it with the user
"use client"
import { useNextRouter } from "@eskais/app-sdk/next"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"

import { app } from "./app" // the same app the server acts with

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
  return (
    <DataLayer app={app} user={user} router={router} locale={locale}>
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

export const action = `export const blockCustomer = defineBulkAction(customers, {
  id: "customers.block",
  label: "Block",
  confirm: { tone: Tone.destructive, description: "Blocks the customer" },
  can: ({ row }) => row?.status !== customerStatus.values.blocked || { allowed: false, reason: "Already blocked." },
  batch: (rows, _input, { signal }) => api.block(rows.map((c) => c.id), { signal }),
  optimistic: (c) => ({ ...c, status: customerStatus.values.blocked }),
})

<ResourcePage resource={customers} rowActions={[blockCustomer]} bulkActions={[blockCustomer]} />`

export const backends = `import { springService } from "@eskais/app-sdk/spring"

// ?page=0&size=25&sort=name,asc&sort=id,desc; reads Page, PagedModel ({ page: { … } }) or Slice (slice: true)
const service = springService<Customer, number>("/api/customers", {
  springFilter: true, // ?filter=status in ['active'] and createdAt >: '2026-01-01'
  version: { read: VersionRead.etag, send: VersionSend.ifMatch },
})
// ProblemDetail (RFC 9457) and Bean Validation errors become ServiceErrors with field errors`

export const contract = `npx app-sdk openapi --out openapi.json   # reads src/app.ts, or --app src/admin/app.ts`

export const contractEndpoints = `export const app = defineApp({
  resources: [customers, orders],
  permissions: Permission, // documents GET /me
  locales: [english, spanish],
  endpoints: { session: true, views: true, audit: "/v1/audit" }, // its default path, or yours
})`

export const session = `export const Permission = { customersBlock: "customers.block", ordersRefund: "orders.refund" } as const

// GET /me answers { id, name, permissions: ["customers.block"] }
export const app = defineApp({ resources: [customers, orders], permissions: Permission, me: () => api.me() })

declare module "@eskais/app-sdk" {
  interface Register { permissions: typeof Permission; user: Me } // has() takes only these names
}

<DataLayer app={app} locale={locale}>…</DataLayer> // reads me(), or takes user={user} from the server

// on the server, the same person
app.as(user).has(Permission.customersBlock)`

export const more = `export const customers = defineResource("customers", {
  // …
  shortcuts: { list: "g c", create: "n" }, // navItem(customers) goes with g c; n opens New on its page
  fields: {
    // …
    segment: relation(() => segments, { label: "Segment", show: "name", input: "segmentId", create: true }), // "Create “x”"
    startsAt: datetime({ label: "Starts" }), // a date and time picker
    color: color({ label: "Colour" }),
  },
})

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email" },
  mode: ImportMode.upsert,
  key: "email",
})

<ResourcePage resource={customers} importer={customerImport} />`

export const relations = `export const orders = defineResource("orders", {
  // …
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true }),
    // the row carries { id, name }; a save sends customerId
    customer: relation(() => customers, { label: "Customer", show: "name", input: "customerId", required: true }),
    // the row carries the ids, and the list reads the names in one request
    tagIds: relation(() => tags, { label: "Tags", show: "name", multiple: true, load: true }),
    // records of the order's own, saved with it
    lines: lines({ product: text({ label: "Product" }), units: number({ label: "Units", min: 1 }) }, { label: "Lines" }),
    shipping: group({ street: text({ label: "Street" }), city: text({ label: "City" }) }, { label: "Shipping" }),
  },
})

export const customers = defineResource("customers", {
  // …
  related: { orders: hasMany("orders", { foreignKey: "customerId" }) }, // a tab with their orders
})`

export const wordsCode = `import { defineWords } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"

const words = defineWords("late-orders", {
  title: "Late orders",
  count: "{count, plural, one {# order is late} other {# orders are late}}",
})

export function LateOrders({ count }: { count: number }) {
  const t = useText()
  return (
    <section>
      <h2>{t(words.title)}</h2>
      <p>{t(words.count({ count }))}</p>
    </section>
  )
}`

export const translateCode = `// admin/es/orders.ts: the orders in Spanish
import { translate } from "@eskais/app-sdk"

export default [
  translate(orders, "es", {
    one: "Pedido",
    other: "Pedidos",
    fields: { number: "Número", customer: "Cliente", total: "Total", status: "Estado" },
  }),
  translate(orderStatus, "es", { pending: "Pendiente", paid: "Pagado", cancelled: "Cancelado" }),
  translate(refundOrder, "es", { label: "Reembolsar", fields: { amount: "Importe", reason: "Motivo" } }),
]

// admin/locales.ts
export const spanish = defineLocale("es", { base: es, words: { orders: () => import("./es/orders") } })`

export const messagesJson = `{
  "resources": {
    "orders": { "notFound": "We couldn't find that order.", "create": "Place an order" },
    "order-lines": { "gender": "f" }
  },
  "errors": { "codes": { "card_declined": "The card was declined." } }
}`

export const shippedJson = `{
  "create": "{gender, select, f {Nueva {one}} other {Nuevo {one}}}",
  "importRows": "Importar {count} {count, plural, one {fila} other {filas}}",
  "controls": { "date": { "clear": "Borrar la fecha" } }
}`

export const plainLocale = `import en from "@eskais/app-sdk/locales/en.json"
import { defineLocale } from "@eskais/app-sdk"

import mine from "./messages/en.json"

// A key you leave out comes from base: a new release's keys never break the app.
export const locale = defineLocale("en", { base: en, messages: mine })`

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
<DataLayer router={router} app={app} user={user} locale={locale}>…</DataLayer>

// app/(admin)/[[...path]]/page.tsx: the titles in the request's language
const page = navPage(nav, {
  render: () => <AdminScreen />,
  session: getSession,
  locale: async () => fromNextIntl(await getTranslations("eskais"), { locale: await getLocale() }),
})`

export const thirdPartyResource = `import { data, defineResource, readOnlyService, PagePositionKind } from "@eskais/app-sdk"

// A carrier's shipments as a resource: list and read, no writes. New, Edit and Delete don't
// show, and an agent's create fails with "create isn't available: this resource is read-only."
export const shipments = defineResource("shipments", {
  one: "Shipment",
  other: "Shipments",
  service: readOnlyService({
    capabilities: { position: PagePositionKind.cursor },
    async list(query, { signal }) {
      const page = await carrierApi.shipments({ limit: query.size, after: cursorOf(query) }, { signal })
      return { items: page.items, hasMore: page.hasMore, nextCursor: page.items.at(-1)?.id ?? null }
    },
    get: (id, { signal }) => carrierApi.shipment(id, { signal }),
  }),
  title: (shipment) => shipment.trackingNumber,
  fields: {
    id: text(),
    trackingNumber: text({ label: "Tracking number" }),
    deliveredOn: date({ label: "Delivered", nullable: true }),
  },
})`

export const thirdPartyAction = `export const createLabel = defineAction(orders, {
  id: "orders.createLabel",
  label: "Create the label",
  can: ({ row }) => row?.status === orderStatus.values.paid || { allowed: false, reason: "The order isn't paid." },
  run: (order, _input, { signal }) => carrierApi.createLabel(order.id, order.shipping, { signal }),
  invalidates: () => [shipments], // the order refreshes, and the shipments list with it
})`

export const thirdPartyTab = `export const customers = defineResource("customers", {
  // …
  detail: {
    tabs: [{ id: "tickets", label: "Tickets", content: (customer) => <SupportTickets email={customer.email} /> }], // /customers/7/tickets
    sections: [{ id: "billing", content: (customer) => <BillingSummary customerId={customer.id} /> }],
    aside: (customer) => <CustomerHealth customer={customer} />,
  },
})

function SupportTickets({ email }: { email: string }) {
  const { data } = useQuery({ queryKey: ["tickets", email], queryFn: ({ signal }) => helpdesk.search(email, { signal }) })
  return <List aria-label="Support tickets" items={data ?? []} />
}`

export const customPage = `export const nav = defineNav({
  items: [
    navItem(orders, { screens: { create: OrderWizard, detail: OrderPage } }),
    { id: "today", label: "Today", icon: SunIcon, to: "/today", screen: TodayPage },
  ],
})

// The record is read and permitted before this mounts; start from the block and change a part
function OrderPage({ resource, id, row }: RecordScreenProps<Order>) {
  return (
    <PageLayout>
      {row.status === orderStatus.values.held ? <HeldNotice order={row} /> : null}
      <ResourceDetail resource={resource} id={id} />
    </PageLayout>
  )
}`

export const i18nCheckCode = `npx app-sdk i18n check
npx app-sdk i18n check --messages src/messages --src src --max-action-words 3 --json`
