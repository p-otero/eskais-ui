import {
  belongsTo,
  createSession,
  defineResource,
  embeds,
  hasMany,
  manyToMany,
  memoryRouter,
  memoryService,
  ResourceAction,
  RowsMode,
  type ResourceService,
} from "@eskais/app-sdk"
import { z } from "zod"

const country = z.object({ id: z.number(), name: z.string().meta({ title: "Nombre" }) })
const customer = z.object({
  id: z.number(),
  name: z.string().min(1).meta({ title: "Nombre" }),
  email: z.email().meta({ title: "Email" }),
  countryId: z.number().meta({ title: "País" }),
})
const tag = z.object({ id: z.number(), name: z.string().min(2).meta({ title: "Nombre" }) })
const address = z.object({ street: z.string().meta({ title: "Calle" }), city: z.string().meta({ title: "Ciudad" }) })
const line = z.object({
  id: z.number(),
  orderId: z.number(),
  product: z.string().min(1).meta({ title: "Producto" }),
  quantity: z.number().min(1).meta({ title: "Cantidad" }),
})
const order = z.object({
  id: z.number(),
  number: z.string().min(1).meta({ title: "Número" }),
  customerId: z.number().meta({ title: "Cliente" }),
  tagIds: z.array(z.number()).meta({ title: "Etiquetas" }),
  address: address.optional().meta({ title: "Dirección" }),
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
  const countries = defineResource<z.infer<typeof country>>()({
    key: "shop-countries",
    label: { one: "País", other: "Países" },
    schema: country,
    service: counting("countries", countryService, counts),
    title: (row) => row.name,
  })
  const customers = defineResource<z.infer<typeof customer>>()({
    key: "shop-customers",
    label: { one: "Cliente", other: "Clientes" },
    schema: customer,
    service: counting("customers", customerService, counts),
    title: (row) => row.name,
    description: (row) => row.email,
    routes: { base: "customers" },
    relations: {
      country: belongsTo(() => countries, { key: "countryId" }),
      orders: hasMany("shop-orders", { foreignKey: "customerId" }),
    },
    columns: [{ key: "name" }, { key: "email" }, { key: "country.name" }],
  })
  const tags = defineResource<z.infer<typeof tag>>()({
    key: "shop-tags",
    label: { one: "Etiqueta", other: "Etiquetas" },
    schema: tag,
    service: counting("tags", tagService, counts),
    title: (row) => row.name,
  })
  const lines = defineResource<z.infer<typeof line>>()({
    key: "shop-lines",
    label: { one: "Línea", other: "Líneas" },
    schema: line,
    service: lineService,
    title: (row) => row.product,
  })
  const orders = defineResource<z.infer<typeof order>>()({
    key: "shop-orders",
    label: { one: "Pedido", other: "Pedidos" },
    schema: order,
    service: counting("orders", orderService, counts),
    title: (row) => row.number,
    routes: { base: "orders" },
    relations: {
      customer: belongsTo(() => customers, { key: "customerId" }),
      tags: manyToMany(() => tags, { key: "tagIds" }),
      lines: hasMany(() => lines, { foreignKey: "orderId", mode: RowsMode.inline }),
      address: embeds(address),
    },
    columns: [{ key: "number" }, { key: "customer" }, { key: "customer.country.name" }, { key: "tags" }],
    fields: [{ key: "number" }, { key: "customer" }, { key: "tags" }, { key: "lines" }, { key: "address" }],
  })
  const session = createSession({
    user: { name: "Ana" },
    can: (action, subject) =>
      options.hideCustomers === true && subject?.resource === "shop-customers" && action === ResourceAction.get
        ? { allowed: false, reason: "Sin acceso a clientes." }
        : true,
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
