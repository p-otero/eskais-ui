import {
  createSession,
  defineResource,
  hasMany,
  Loaded,
  memoryRouter,
  memoryService,
  RowsMode,
  TextFormat,
  type ResourceService,
} from "@eskais/app-sdk"
import { z } from "zod"

import { data, group, number, relation, text } from "@/components/ui/fields"

const country = z.object({ id: z.number(), name: z.string() })
const customer = z.object({
  id: z.number(),
  name: z.string().min(1),
  email: z.email(),
  countryId: z.number(),
})
const tag = z.object({ id: z.number(), name: z.string().min(2) })
const address = z.object({ street: z.string(), city: z.string() })
const line = z.object({
  id: z.number(),
  orderId: z.number(),
  product: z.string().min(1),
  quantity: z.number().min(1),
})
const order = z.object({
  id: z.number(),
  number: z.string().min(1),
  customerId: z.number(),
  tagIds: z.array(z.number()),
  address: address.optional(),
})

type Counts = Record<string, number>

function counting<T, Id>(name: string, service: ResourceService<T, Id>, counts: Counts): ResourceService<T, Id> {
  const bump = (method: string) => {
    counts[`${name}.${method}`] = (counts[`${name}.${method}`] ?? 0) + 1
  }
  return {
    ...service,
    list: (query, context) => {
      bump("list")
      return service.list(query, context)
    },
    get: (id, context) => {
      bump("get")
      return service.get(id, context)
    },
    getMany: (ids, context) => {
      bump("getMany")
      return service.getMany!(ids, context)
    },
  }
}

function shop(options: { path?: string; hideCustomers?: boolean } = {}) {
  const counts: Counts = {}
  const countryService = memoryService(country, {
    rows: [
      { id: 34, name: "España" },
      { id: 33, name: "Francia" },
    ],
  })
  const customerService = memoryService(customer, {
    seed: 3,
    count: 8,
    generate: { countryId: (rng) => rng.pick([33, 34]) },
  })
  const tagService = memoryService(tag, {
    rows: [
      { id: 1, name: "Urgente" },
      { id: 2, name: "Regalo" },
    ],
  })
  const lineService = memoryService(line, {
    rows: [
      { id: 1, orderId: 1, product: "Silla", quantity: 2 },
      { id: 2, orderId: 1, product: "Mesa", quantity: 1 },
    ],
  })
  const orderService = memoryService(order, {
    rows: Array.from({ length: 20 }, (_, index) => ({
      id: index + 1,
      number: `PO-${String(100 + index)}`,
      customerId: (index % 8) + 1,
      tagIds: index % 2 === 0 ? [1] : [1, 2],
      address: { street: "Gran Vía 1", city: "Madrid" },
    })),
  })
  const countries = defineResource("shop-countries", {
    one: "País",
    other: "Países",
    service: counting("countries", countryService, counts),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre" }),
    },
  })
  const customers = defineResource("shop-customers", {
    one: "Cliente",
    other: "Clientes",
    service: counting("customers", customerService, counts),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true }),
      email: text({ label: "Email", required: true, format: TextFormat.email }),
      countryId: relation(() => countries, { label: "País", required: true, show: "name", load: true }),
    },
    related: { orders: hasMany("shop-orders", { foreignKey: "customerId" }) },
    can: { get: () => (options.hideCustomers === true ? { allowed: false, reason: "Sin acceso a clientes." } : true) },
    description: (row) => row.email,
    routes: { base: "customers" },
  })
  const tags = defineResource("shop-tags", {
    one: "Etiqueta",
    other: "Etiquetas",
    service: counting("tags", tagService, counts),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true, minLength: 2 }),
    },
  })
  const lines = defineResource("shop-lines", {
    one: "Línea",
    other: "Líneas",
    service: lineService,
    title: (row) => row.product,
    fields: {
      id: data(z.number()),
      orderId: number({ required: true }),
      product: text({ label: "Producto", required: true }),
      quantity: number({ label: "Cantidad", required: true, min: 1 }),
    },
  })
  const orders = defineResource("shop-orders", {
    one: "Pedido",
    other: "Pedidos",
    service: counting("orders", orderService, counts),
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Número", required: true }),
      customerId: relation(() => customers, { label: "Cliente", required: true, show: "name", load: true }),
      tagIds: relation(() => tags, { label: "Etiquetas", show: "name", load: true, multiple: true }),
      address: group(
        {
          street: text({ label: "Calle" }),
          city: text({ label: "Ciudad" }),
        },
        { label: "Dirección", column: false, loaded: Loaded.detail },
      ),
    },
    related: { lines: hasMany(() => lines, { foreignKey: "orderId", mode: RowsMode.inline }) },
    routes: { base: "orders" },
  })
  const session = createSession({
    user: { name: "Ana" },
  })
  const router = memoryRouter(options.path ?? "/orders")
  return {
    orders,
    customers,
    countries,
    tags,
    lines,
    orderService,
    customerService,
    lineService,
    counts,
    session,
    router,
  }
}

export { shop }
