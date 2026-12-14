import { z } from "zod"

import {
  ActionScope,
  belongsTo,
  bodyVersion,
  createBackendClient,
  defineAction,
  defineApp,
  defineLocale,
  defineLocales,
  defineNav,
  definePermissions,
  defineQueryCodec,
  defineResource,
  defineTenant,
  defineThread,
  defineValues,
  defineWorkflow,
  ErrorFormat,
  FilterKind,
  HttpMethod,
  Idempotency,
  ifMatchVersion,
  memoryService,
  navItem,
  QueryPreset,
  restHistory,
  restService,
  restThread,
  springService,
  TenantLocation,
  TenantTransport,
  type TenantRecord,
} from "../../../../src/index.ts"

const place = { kind: TenantLocation.path } as const

export const tenant = defineTenant({
  location: place,
  list: () => createBackendClient().get<readonly TenantRecord[]>("/api/tenants"),
})

const tenantSentBy = (transport: TenantTransport) =>
  defineTenant({ location: place, send: { transport }, list: () => Promise.resolve([]) })

const customer = z.object({
  id: z.number(),
  name: z.string().min(1),
  email: z.email(),
  status: z.enum(["active", "blocked"]),
  countryId: z.string(),
  planId: z.string(),
  createdAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable(),
})
type Customer = z.infer<typeof customer>
type CustomerFilter = { status?: string; countryId?: string; createdAt?: { from: string; to: string } }

/** Every option of `restService` that changes a URL's query, and a soft delete by query. */
export const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: restService<Customer, number, CustomerFilter>("/api/customers", {
    tenant,
    version: ifMatchVersion(),
    batch: { size: 50 },
    aggregate: true,
    bulkByQuery: true,
    restore: true,
    paths: { count: "/api/customers/count" },
  }),
  title: (row) => row.name,
  filters: [
    { key: "status", as: FilterKind.multiSelect },
    { key: "countryId" },
    { key: "createdAt", as: FilterKind.dateRange },
  ],
  relations: { plan: belongsTo(() => plans, { key: "planId" }) },
  idempotency: { create: Idempotency.key },
  audit: { history: restHistory({ url: (id: number) => `/api/customers/${String(id)}/revisions` }) },
})

const order = z.object({
  id: z.number(),
  customerId: z.number(),
  number: z.string(),
  total: z.number(),
  version: z.number(),
})
type Order = z.infer<typeof order>

/** A Spring backend, scoped to a parent, with the version in the body and the tenant in the query. */
export const orders = defineResource<Order>()({
  key: "orders",
  label: { one: "Order", other: "Orders" },
  schema: order,
  service: springService<Order, number, { customerId?: number; number?: string }>(
    "/api/customers/{customerId}/orders",
    {
      tenant: tenantSentBy(TenantTransport.query),
      version: bodyVersion(),
      errorFormat: ErrorFormat.spring,
      paths: {
        get: "/api/orders",
        update: "/api/orders",
        remove: "/api/orders",
        list: "/api/customers/{customerId}/orders",
      },
    },
  ),
  title: (row) => row.number,
  scope: { parent: () => customers, key: "customerId" },
  filters: [{ key: "number" }],
})

const product = z.object({ id: z.string(), name: z.string(), price: z.number() })
type Product = z.infer<typeof product>

/** A query codec, `PUT`, and the tenant in the path. */
export const products = defineResource<Product>()({
  key: "products",
  label: { one: "Product", other: "Products" },
  schema: product,
  service: restService<Product, string, { name?: string; price?: { min: number; max: number } }>(
    "/v2/{tenant}/products",
    {
      tenant: tenantSentBy(TenantTransport.path),
      updateMethod: "PUT",
      query: defineQueryCodec({ preset: QueryPreset.spring, prefix: "p.", search: "text" }),
    },
  ),
  title: (row) => row.name,
  filters: [{ key: "name" }, { key: "price", as: FilterKind.numberRange }],
})

const plan = z.object({ id: z.string(), name: z.string() })

/** Not called over REST yet: the document gives it the default paths. Every tenant reads it alike. */
export const plans = defineResource<z.infer<typeof plan>>()({
  key: "plans",
  label: { one: "Plan", other: "Plans" },
  schema: plan,
  service: memoryService(plan, { rows: [] }),
  title: (row) => row.name,
})

export const block = defineAction<Customer, { note: string }, unknown>({
  id: "customers.block",
  label: "Block",
  resource: customers,
  input: z.object({ note: z.string().min(3) }),
  idempotency: Idempotency.key,
  run: () => Promise.resolve(null),
})

/** Endpoints of the backend's own: under a record, with and without a body, and over several. */
export const activate = defineAction({
  id: "customers.activate",
  label: "Activate",
  resource: customers,
  request: { path: "{id}/activate" },
})

export const changePlan = defineAction({
  id: "customers.changePlan",
  label: "Change plan",
  resource: customers,
  input: z.object({ planId: z.string(), from: z.iso.date() }),
  idempotency: Idempotency.key,
  request: { path: "{id}/plans/{planId}", method: HttpMethod.put, body: { notify: true } },
})

export const assign = defineAction({
  id: "customers.assign",
  label: "Assign",
  resource: customers,
  scope: ActionScope.bulk,
  input: z.object({ ownerId: z.number() }),
  request: { path: "assign", returns: z.object({ assigned: z.number() }) },
})

/** One endpoint for every state, with the input of the one that asks. */
export const customerStatus = defineWorkflow({
  resource: customers,
  field: "status",
  states: defineValues({ active: "active", blocked: "blocked" }),
  request: { path: "{id}/status" },
  transitions: {
    reopen: { label: "Reopen", from: ["blocked"], to: "active" },
    suspend: { label: "Suspend", from: ["active"], to: "blocked", input: z.object({ reason: z.string() }) },
  },
})

export const messages = defineThread(customers, {
  id: "messages",
  source: restThread<Customer, number>({ url: (id) => `/api/customers/${String(id)}/messages`, cursor: true }),
})

const Operation = { read: "read", manage: "manage" } as const

export const app = defineApp({
  id: "shop",
  resources: [customers, orders, products, plans],
  actions: [block, activate, changePlan, assign, ...customerStatus.all()],
  tenant,
  shared: [plans],
  endpoints: { approvals: true, audit: true, views: true, notifications: true, session: true },
  threads: [messages],
  nav: defineNav({ items: [navItem(customers)] }),
  permissions: definePermissions({
    operations: Operation,
    uses: { list: Operation.read, get: Operation.read, create: Operation.manage, update: Operation.manage },
    roles: (claims: { roles: string[] }) => claims.roles,
    rules: { roles: { admin: { [Operation.read]: true, [Operation.manage]: true } } },
  }),
  i18n: defineLocales({ locales: [defineLocale("en", { messages: {} })], default: "en" }),
})
