import { z } from "zod"

import {
  bodyVersion,
  choiceField,
  data,
  dateField,
  datetimeField,
  defineAction,
  defineApp,
  defineBulkAction,
  defineLocale,
  defineNav,
  defineResource,
  defineValues,
  ErrorFormat,
  Filter,
  HttpMethod,
  Idempotency,
  ifMatchVersion,
  memoryService,
  navItem,
  numberField,
  relationField,
  restService,
  textField,
  TextFormat,
  type NumberRange,
} from "../../../../src/index.ts"
import { springService } from "../../../../src/entry/spring.ts"
import { createBackendClient, defineQueryCodec, QueryPreset } from "../../../../src/entry/auth.ts"
import { defineTenant, TenantLocation, TenantTransport, type TenantRecord } from "../../../../src/entry/settings.ts"
import { defineThread, defineWorkflow, restThread } from "../../../../src/entry/features.ts"
import { restHistory } from "../../../../src/entry/history.ts"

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
type CustomerFilter = { status?: string[]; countryId?: string; createdAt?: { from: string; to: string } }

/** Every option of `restService` that changes a URL's query, and a soft delete by query. */
export const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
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
  fields: {
    id: data(z.number()),
    name: textField({ required: true }),
    email: textField({ required: true, format: TextFormat.email }),
    status: choiceField(defineValues({ active: "Active", blocked: "Blocked" }), {
      required: true,
      filter: Filter.multiple,
    }),
    countryId: textField({ required: true, filter: true }),
    planId: relationField(() => plans, { required: true, show: "name", load: true }),
    createdAt: datetimeField({ required: true, filter: true }),
    deletedAt: datetimeField({ required: true, nullable: true }),
  },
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
export const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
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
  fields: {
    id: data(z.number()),
    customerId: numberField({ required: true }),
    number: textField({ required: true, filter: true }),
    total: numberField({ required: true }),
    version: numberField({ required: true, readOnly: true }),
  },
  filters: { customerId: data(z.number()) },
  scope: { parent: () => customers, key: "customerId" },
})

const product = z.object({ id: z.string(), name: z.string(), price: z.number() })
type Product = z.infer<typeof product>

/** A query codec, `PUT`, and the tenant in the path. */
export const products = defineResource("products", {
  one: "Product",
  other: "Products",
  service: restService<Product, string, { name?: string; price?: NumberRange }>("/v2/{tenant}/products", {
    tenant: tenantSentBy(TenantTransport.path),
    updateMethod: "PUT",
    query: defineQueryCodec({ preset: QueryPreset.spring, prefix: "p.", search: "text" }),
  }),
  title: (row) => row.name,
  fields: {
    id: data(z.string()),
    name: textField({ required: true, filter: true }),
    price: numberField({ required: true, filter: true }),
  },
})

const plan = z.object({ id: z.string(), name: z.string() })

/** Not called over REST yet: the document gives it the default paths. Every tenant reads it alike. */
export const plans = defineResource("plans", {
  one: "Plan",
  other: "Plans",
  service: memoryService(plan, { rows: [] }),
  title: (row) => row.name,
  fields: {
    id: data(z.string()),
    name: textField({ required: true }),
  },
})

export const Permission = { customersBlock: "customers.block" } as const

export const block = defineAction(customers, {
  id: "customers.block",
  label: "Block",
  input: {
    note: textField({ required: true, minLength: 3 }),
  },
  can: ({ has }) => has(Permission.customersBlock),
  idempotency: Idempotency.key,
  run: () => Promise.resolve(null),
})

/** Endpoints of the backend's own: under a record, with and without a body, and over several. */
export const activate = defineAction(customers, {
  id: "customers.activate",
  label: "Activate",
  request: { path: "{id}/activate" },
})

export const changePlan = defineAction(customers, {
  id: "customers.changePlan",
  label: "Change plan",
  input: {
    planId: textField({ required: true }),
    from: dateField({ required: true }),
  },
  idempotency: Idempotency.key,
  request: { path: "{id}/plans/{planId}", method: HttpMethod.put, body: { notify: true } },
})

export const assign = defineBulkAction(customers, {
  id: "customers.assign",
  label: "Assign",
  input: {
    ownerId: numberField({ required: true }),
  },
  request: { path: "assign", returns: z.object({ assigned: z.number() }) },
})

/** One endpoint for every state, with the input of the one that asks. */
export const customerStatus = defineWorkflow({
  resource: customers,
  field: "status",
  states: defineValues({ active: "Active", blocked: "Blocked" }),
  request: { path: "{id}/status" },
  transitions: {
    reopen: { label: "Reopen", from: ["blocked"], to: "active" },
    suspend: {
      label: "Suspend",
      from: ["active"],
      to: "blocked",
      input: {
        reason: textField({ required: true }),
      },
    },
  },
})

export const messages = defineThread(customers, {
  id: "messages",
  source: restThread<Customer, number>({ url: (id) => `/api/customers/${String(id)}/messages`, cursor: true }),
})

export const nav = defineNav({ items: [navItem(customers)] })

export const app = defineApp({
  id: "shop",
  resources: [customers, orders, products, plans],
  actions: [block, activate, changePlan, assign, ...customerStatus.all()],
  tenant,
  shared: [plans],
  endpoints: { audit: true, views: true, notifications: true, session: true },
  threads: [messages],
  permissions: Permission,
  locales: [defineLocale("en", { messages: {} })],
})
