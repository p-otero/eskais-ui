export const install = `npm install @eskais/app-sdk @tanstack/react-query zod
npx shadcn@latest add @eskais/resource-page @eskais/nav-shell @eskais/nav-breadcrumb`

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

// Stripe's charges as a resource: list and read, no writes. New, Edit and Delete don't show, and an
// agent's create fails with "create isn't available: this resource is read-only."
export const charges = defineResource<Charge>()({
  key: "charges",
  service: readOnlyService({
    capabilities: { position: PagePositionKind.cursor },
    async list(query, { signal }) {
      const page = await stripe.charges.list({ limit: query.size, starting_after: cursorOf(query) }, { signal })
      return { items: page.data, hasMore: page.has_more, nextCursor: page.data.at(-1)?.id ?? null }
    },
    get: (id, { signal }) => stripe.charges.retrieve(id, { signal }),
  }),
  title: (charge) => charge.description ?? charge.id,
})`

export const thirdPartyAction = `export const refund = defineAction<Order>({
  id: "orders.refund",
  resource: orders,
  confirm: { tone: Tone.destructive },
  can: (order) => (order?.chargeId ? true : { allowed: false, reason: msg("orders.notCharged") }),
  run: async (target, _input, { signal }) => {
    for (const order of rowsOf(target)) await stripe.refunds.create({ charge: order.chargeId }, { signal })
  },
  invalidates: () => [charges], // the order refreshes, and the charges list with it
})`

export const thirdPartyTab = `export const customers = defineResource<Customer>()({
  key: "customers",
  // …
  detail: {
    tabs: [{ id: "tickets", content: (customer) => <ZendeskTickets email={customer.email} /> }], // /customers/7/tickets
    sections: [{ id: "billing", content: (customer) => <BillingSummary customerId={customer.id} /> }],
    aside: (customer) => <CustomerHealth customer={customer} />,
  },
})

function ZendeskTickets({ email }: { email: string }) {
  const { data } = useQuery({ queryKey: ["zendesk", email], queryFn: ({ signal }) => zendesk.search(email, { signal }) })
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

export const errorsPolicy = `import { defineErrors, ErrorReason, Feedback, firebaseErrors, msg } from "@eskais/app-sdk"

export const errors = defineErrors({
  adapters: [firebaseErrors], // HttpsError, Auth and Firestore codes; details.reason wins when it's a reason
  codes: {
    // the backend's own slug, classified and worded instead of shown raw
    card_declined: { reason: ErrorReason.validation, message: msg("payments.cardDeclined") },
  },
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast }, // an action's own feedback: { success, error } wins
})

<DataLayer locale={locale} session={session} errors={errors}>…</DataLayer>

// Anywhere: classify by reason, never by message text
const error = errors.classify(thrown) // { reason: "session-expired", code, fields, … }
errors.text(error, locale) // the catalog's errors.session-expired, or the code's own message`

export const reauth = `import { useReauthenticate } from "@eskais/app-sdk/react"

// A 401 or session-expired error pauses the call; every call that fails meanwhile waits for the same
// sign-in, then runs again once. A network error never asks: it retries, and nobody is signed out.
function ReauthDialog({ email }: { email: string }) {
  const [answer, setAnswer] = useState<((done: boolean) => void) | undefined>()
  useReauthenticate(() => new Promise<boolean>((resolve) => setAnswer(() => resolve)))
  const settle = (done: boolean) => {
    answer?.(done)
    setAnswer(undefined)
  }
  return (
    <FormDialog
      open={answer !== undefined}
      onOpenChange={(open) => !open && settle(false)}
      schema={passwordSchema}
      onSubmit={async ({ password }) => {
        await authClient.signIn.email({ email, password }) // or Firebase's reauthenticateWithCredential
        settle(true)
      }}
      …
    />
  )
}`

export const idempotency = `import { defineAction, defineResource, Idempotency } from "@eskais/app-sdk"

export const payments = defineResource<Payment>()({
  key: "payments",
  // create sends one Idempotency-Key per submit and retries on a network error with the same key
  idempotency: { create: Idempotency.key, update: Idempotency.idempotent },
  …
})

export const capture = defineAction<Payment>({
  id: "payments.capture",
  resource: payments,
  idempotency: Idempotency.key, // never retried without it: a write runs once
  run: (target, _input, { signal, idempotencyKey }) =>
    api.capture(idOf(target), { signal, headers: { "Idempotency-Key": idempotencyKey! } }),
})`

export const actionDialog = `import { useActionDialog } from "@eskais/app-sdk/react"

function RefundDialog({ order }: { order: Order }) {
  const refund = useActionDialog(refundOrder, { target: { kind: ActionTargetKind.row, row: order } })
  return (
    <FormDialog
      open={refund.open}
      onOpenChange={refund.setOpen}
      schema={refundInput}
      onSubmit={refund.submit} // a second press joins the first; it closes when it succeeds
      …
    >
      {refund.errorText ? <Alert tone="destructive">{refund.errorText}</Alert> : null}
    </FormDialog>
  )
}`

export const bulkAction = `import { defineBulkAction, Idempotency } from "@eskais/app-sdk"
import { useBulkAction } from "@eskais/app-sdk/react"

export const refundOrders = defineBulkAction<Order>({
  id: "orders.refund",
  resource: orders,
  idempotency: Idempotency.key, // each row keeps its key, also when retrying the failed ones
  parallel: 4,
  each: (order, _input, { signal, idempotencyKey }) => api.refund(order.id, { signal, idempotencyKey }),
})

// ResourcePage's selection bar does this: a toast with "3 done, 2 failed", each reason, and "Retry failed"
const bulk = useBulkAction(refundOrders, { selection: view.selection })
await bulk.run(view.selection.actionTarget(rows)) // the failed rows stay selected
bulk.failed // [{ row, error: { reason: "validation", code: "card_declined" } }]
await bulk.retryFailed()`

export const permissionsCode = `// permissions.ts: shared by the server and the browser
import { definePermissions, msg, ResourceAction } from "@eskais/app-sdk"

export const Op = { read: "read", write: "write", approve: "approve", configure: "configure" } as const
export const Role = { admin: "admin", manager: "manager", clerk: "clerk", viewer: "viewer" } as const
type Claims = { userId: string; role: Role }

export const permissions = definePermissions({
  operations: Op,
  // which operation each built-in use needs; get, restore and import follow list, remove and create
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.export]: Op.read,
    [ResourceAction.create]: Op.write,
    [ResourceAction.update]: Op.write,
    [ResourceAction.remove]: Op.write,
    "settings.read": Op.configure, // a nav item's can
  },
  roles: (claims: Claims) => claims.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, write: true, approve: true, configure: true },
      [Role.manager]: { read: true, write: true, approve: true },
      [Role.clerk]: { read: true, write: true },
      [Role.viewer]: { read: true, write: () => ({ allowed: false, reason: msg("permissions.readOnly") }) },
    },
    // a resource's rules narrow what the roles grant, per row when given one
    resources: {
      orders: {
        write: (ctx, row?: Order) => row === undefined || row.ownerId === ctx.claims.userId || ctx.roles.includes(Role.admin),
        approve: (ctx, row?: Order) =>
          row === undefined || row.total <= 5_000 || ctx.roles.includes(Role.admin) ||
          { allowed: false, reason: msg("permissions.overLimit") },
      },
    },
  },
})

// one line types every requires with your operations
declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof permissions
  }
}`

export const approvalCode = `export const approveOrder = defineAction<Order>({
  id: "orders.approve",
  resource: orders,
  scope: [ActionScope.row, ActionScope.bulk],
  requires: Op.approve, // the session is asked for "approve", per row; Op.ship wouldn't compile
  confirm: { title: msg("orders.approveTitle") },
  can: (o) => (o && o.status !== OrderStatus.pending ? { allowed: false, reason: msg("orders.onlyPending") } : true),
  run: (target, _input, { signal }) => api.approve(idsOf(target), { signal }),
})

// a column or field the session can't see isn't there: tables, lists, forms, the record page, agents' exports
columns: [{ key: "number" }, { key: "margin", requires: Op.approve }]

// your own controls ask the same way
const allowed = usePermission(Op.approve, { resource: orders, row }) // true, or { allowed: false, reason }
permissions.check(Op.approve, { claims, resource: orders, row }) // anywhere, with the claims`

export const permissionsNext = `// admin/session.ts: the request's user and claims, once per request
import { nextPermissionSession } from "@eskais/app-sdk/next/server"

export const { getSession, payload } = nextPermissionSession(permissions, async ({ cookies }) => {
  const user = await verify(cookies.get("session")?.value) // your auth library
  return user ? { user, claims: { userId: user.id, role: user.role } } : undefined
})

// app/(admin)/layout.tsx: a server component hands the claims to the browser as JSON
export default async function AdminLayout({ children }) {
  const session = await payload()
  return session ? <AdminProviders payload={session}>{children}</AdminProviders> : children
}

// admin/providers.tsx: the browser rebuilds the same session from the same rules
const session = usePermissionSession(permissions, payload, locale)
<DataLayer session={session} …>`

export const refreshCode = `export const orders = defineResource<Order>()({
  key: "orders",
  // reload on focus and every 20 s while the list is shown; new orders wait behind "3 new rows"
  refresh: { onFocus: true, interval: 20_000, staleTime: 10_000, newRows: NewRows.hold },
  …
})

// one list of its own
<ResourcePage resource={orders} refresh={{ interval: 5_000 }} />

// the hook says the same: rows, newRows and showNewRows()
const { rows, newRows, showNewRows } = useResourceList(orders)`

export const dialogsCode = `"use client"
import { useDialogs } from "@eskais/app-sdk/react"

function RefundButton({ order }) {
  const dialogs = useDialogs()
  const refund = async () => {
    const reason = await dialogs.prompt({ title: msg("orders.refundReason"), required: true })
    if (reason === null) return // Cancel or Escape
    const sure = await dialogs.confirm({ title: msg("orders.refundTitle"), destructive: true }) // false on Escape
    if (sure) await api.refund(order.id, reason)
  }
  return <Button onClick={refund}>{t("refund")}</Button>
}

// once under the DataLayer; NavShell already renders it
<NavDialogs />`
