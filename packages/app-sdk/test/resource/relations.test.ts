import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  belongsTo,
  childChanges,
  chunkIds,
  ColumnKind,
  defineResource,
  dependentsOf,
  embeds,
  FieldKind,
  FilterKind,
  FormStage,
  hasMany,
  includeOf,
  listAll,
  manyToMany,
  memoryService,
  ResourceScreen,
  resolveRelations,
  restService,
  RowsMode,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  springService,
  TargetKind,
  type ResourceService,
} from "../../src/index.ts"
import { withoutStaleRelations } from "../../src/resource/relations.ts"
import { signal } from "../fixtures.ts"

const country = z.object({ id: z.number(), name: z.string().meta({ title: "Nombre" }) })
const customer = z.object({ id: z.number(), name: z.string(), email: z.email(), countryId: z.number() })
const tag = z.object({ id: z.number(), name: z.string() })
const address = z.object({ street: z.string().meta({ title: "Calle" }), city: z.string() })
const line = z.object({ id: z.number(), orderId: z.number(), product: z.string(), quantity: z.number() })
const order = z.object({
  id: z.number(),
  number: z.string(),
  customerId: z.number(),
  tagIds: z.array(z.number()),
  address: address.optional(),
  customer: z.object({ name: z.string() }).optional(),
})

type Calls = { list: number; get: number; getMany: number }

function counted<T, Id>(service: ResourceService<T, Id>, options: { getMany?: boolean; batchSize?: number } = {}) {
  const calls: Calls = { list: 0, get: 0, getMany: 0 }
  const wrapped: ResourceService<T, Id> = {
    ...service,
    capabilities: {
      ...service.capabilities,
      ...(options.batchSize === undefined ? {} : { batchSize: options.batchSize }),
    },
    list(query, context) {
      calls.list += 1
      return service.list(query, context)
    },
    get(id, context) {
      calls.get += 1
      return service.get(id, context)
    },
  }
  if (options.getMany !== false)
    wrapped.getMany = (ids, context) => {
      calls.getMany += 1
      return service.getMany!(ids, context)
    }
  else delete wrapped.getMany
  return { service: wrapped, calls }
}

function setup(options: { customers?: { getMany?: boolean; batchSize?: number }; snapshot?: boolean } = {}) {
  const countryService = counted(
    memoryService(country, {
      rows: [
        { id: 34, name: "España" },
        { id: 33, name: "Francia" },
      ],
    }),
  )
  const customerService = counted(
    memoryService(customer, { seed: 3, count: 12, generate: { countryId: (rng) => rng.pick([33, 34]) } }),
    options.customers,
  )
  const tagService = counted(memoryService(tag, { seed: 4, count: 6 }))
  const lineService = counted(memoryService(line, { seed: 5, count: 0 }))
  const countries = defineResource<z.infer<typeof country>>()({
    key: "rel-countries",
    label: { one: "País", other: "Países" },
    schema: country,
    service: countryService.service,
    title: (row) => row.name,
  })
  const customers = defineResource<z.infer<typeof customer>>()({
    key: "rel-customers",
    label: { one: "Cliente", other: "Clientes" },
    schema: customer,
    service: customerService.service,
    title: (row) => row.name,
    relations: { country: belongsTo(() => countries, { key: "countryId" }) },
  })
  const tags = defineResource<z.infer<typeof tag>>()({
    key: "rel-tags",
    label: { one: "Etiqueta", other: "Etiquetas" },
    schema: tag,
    service: tagService.service,
    title: (row) => row.name,
  })
  const lines = defineResource<z.infer<typeof line>>()({
    key: "rel-lines",
    label: { one: "Línea", other: "Líneas" },
    schema: line,
    service: lineService.service,
    title: (row) => row.product,
  })
  const orderRows = Array.from({ length: 25 }, (_, index) => ({
    id: index + 1,
    number: `PO-${String(index + 1)}`,
    customerId: (index % 12) + 1,
    tagIds: [(index % 6) + 1, ((index + 1) % 6) + 1],
    ...(options.snapshot === true ? { customer: { name: `Copia ${String((index % 12) + 1)}` } } : {}),
  }))
  const orderService = counted(memoryService(order, { rows: orderRows }))
  const orders = defineResource<z.infer<typeof order>>()({
    key: "rel-orders",
    label: { one: "Pedido", other: "Pedidos" },
    schema: order,
    service: orderService.service,
    title: (row) => row.number,
    relations: {
      customer: belongsTo(() => customers, {
        key: "customerId",
        ...(options.snapshot === true ? { snapshot: ["name"] } : {}),
      }),
      tags: manyToMany(() => tags, { key: "tagIds" }),
      lines: hasMany(() => lines, { foreignKey: "orderId", mode: RowsMode.inline }),
      address: embeds(address),
    },
    columns: [
      { key: "number" },
      { key: "customer" },
      { key: "customer.country.name" },
      { key: "tags" },
      { key: "customer.email", sortable: true },
    ],
    filters: [{ key: "customer" }],
  })
  return { orders, customers, countries, tags, lines, customerService, countryService, tagService, orderService }
}

const page = { filter: {}, sort: [], size: 25, position: { page: 1 } }

test("listAll brings the related records its paths read, one request for all its rows", async () => {
  const calls = counted(memoryService(tag, { rows: [{ id: 1, name: "Red" }] }))
  const tags = defineResource<z.infer<typeof tag>>()({ key: "listed-tags", schema: tag, service: calls.service })
  const item = z.object({ id: z.number(), tagId: z.number() })
  const items = defineResource<z.infer<typeof item>>()({
    key: "tagged-items",
    schema: item,
    service: memoryService(item, {
      rows: [
        { id: 1, tagId: 1 },
        { id: 2, tagId: 1 },
      ],
    }),
    relations: { tag: belongsTo(() => tags, { key: "tagId" }) },
  })
  const { rows } = await listAll(items, { signal: signal() }, { paths: ["tag"] })
  expect(rows).toMatchObject([{ tag: { name: "Red" } }, { tag: { name: "Red" } }])
  expect(calls.calls.getMany).toBe(1)
})

test("a row whose relation id changed drops the old record, unless it brings its own", () => {
  const people = defineResource<z.infer<typeof tag>>()({ key: "owners", schema: tag, service: memoryService(tag) })
  const relations = { owner: belongsTo(() => people, { key: "ownerId" }) }
  const ada = { id: 1, name: "Ada" }
  const before = { id: 7, ownerId: 1, owner: ada }
  expect(withoutStaleRelations(relations, before, { ...before, ownerId: 2 })).toEqual({ id: 7, ownerId: 2 })
  const grace = { id: 2, name: "Grace" }
  const brought = { ...before, ownerId: 2, owner: grace }
  expect(withoutStaleRelations(relations, before, brought)).toBe(brought)
  expect(withoutStaleRelations(relations, before, before)).toBe(before)
})

describe("relations", () => {
  test("column paths through relations are typed, and a wrong one is an error", () => {
    const { orders } = setup()
    expect(orders.columns().map((column) => column.key)).toContain("customer.country.name")
    defineResource<z.infer<typeof order>>()({
      key: "typed",
      label: { one: "x", other: "x" },
      service: memoryService(order, { rows: [] }),
      relations: { customer: belongsTo(() => setup().customers, { key: "customerId" }) },
      columns: [
        { key: "customer.country.name" },
        // @ts-expect-error -- no such field on the customer
        { key: "customer.nope" },
      ],
    })
  })

  test("the include comes from the paths shown, and services send it", async () => {
    const { orders } = setup()
    expect(includeOf(orders.relations, ["number", "customer.name", "tags", "address.city", "customerId"])).toEqual([
      "customer",
      "tags",
    ])
    const urls: string[] = []
    const send: typeof fetch = (input) => {
      urls.push(String(input))
      return Promise.resolve(new Response(JSON.stringify({ content: [] })))
    }
    await restService("/x", { fetch: send }).list({ ...page, include: ["customer", "tags"] }, { signal: signal() })
    await springService("/x", { fetch: send }).list({ ...page, include: ["customer"] }, { signal: signal() })
    expect(urls[0]).toContain("include=customer%2Ctags")
    expect(urls[1]).toContain("projection=customer")
  })

  test("1. what the server embeds is used as it is, with no request of its own", async () => {
    const { orders, customerService } = setup()
    const embedding = {
      ...orders.service,
      list: async (
        query: Parameters<typeof orders.service.list>[0],
        context: Parameters<typeof orders.service.list>[1],
      ) => {
        const result = await orders.service.list(query, context)
        if (query.include?.includes("customer") !== true) return result
        return {
          ...result,
          items: result.items.map((row) => ({ ...row, customer: { id: row.customerId, name: "Servidor" } })),
        }
      },
    }
    const listed: readonly unknown[] = (await embedding.list({ ...page, include: ["customer"] }, { signal: signal() }))
      .items
    const rows = await resolveRelations(orders, listed, ["customer.name"], { signal: signal() })
    expect(rows[0]).toMatchObject({ customer: { name: "Servidor" } })
    expect(customerService.calls).toEqual({ list: 0, get: 0, getMany: 0 })
  })

  test("2. a page reads each relation with one getMany, nested ones too: never N+1", async () => {
    const { orders, customerService, countryService, tagService } = setup()
    const seeded: string[] = []
    const result = await orders.listWith(page, { signal: signal(), seed: (resource) => seeded.push(resource.key) }, [
      "customer.name",
      "customer.country.name",
      "tags",
    ])
    expect(result.items).toHaveLength(25)
    expect(result.items[0]?.customer).toMatchObject({ id: 1 })
    expect(typeof result.items[0]?.customer?.country?.name).toBe("string")
    expect(result.items[0]?.tags?.map((entry) => entry.id)).toEqual([1, 2])
    expect(customerService.calls).toEqual({ list: 0, get: 0, getMany: 1 })
    expect(countryService.calls).toEqual({ list: 0, get: 0, getMany: 1 })
    expect(tagService.calls).toEqual({ list: 0, get: 0, getMany: 1 })
    expect(seeded.filter((key) => key === "rel-customers")).toHaveLength(12)
  })

  test("2. ids go in chunks of the service's batchSize", async () => {
    const { orders, customerService } = setup({ customers: { batchSize: 5 } })
    await orders.listWith(page, { signal: signal() }, ["customer.name"])
    expect(customerService.calls.getMany).toBe(3)
    expect(chunkIds([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]])
    expect(chunkIds([1, 2], undefined)).toEqual([[1, 2]])
  })

  test("3. without getMany, one get per distinct id and a warning", async () => {
    const { orders, customerService } = setup({ customers: { getMany: false } })
    const warn = vi.fn()
    const result = await orders.listWith(page, { signal: signal(), warn }, ["customer.name"])
    expect(customerService.calls.get).toBe(12)
    expect(result.items.every((row) => row.customer?.name !== undefined)).toBe(true)
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain("has no getMany")
  })

  test("without getMany, a related record that was deleted is left out, as getMany leaves it", async () => {
    const { orders, customerService } = setup({ customers: { getMany: false } })
    await customerService.service.remove({ kind: TargetKind.ids, ids: [1] }, { signal: signal() })
    const result = await orders.listWith(page, { signal: signal(), warn: () => {} }, ["customer.name"])
    const orphans = result.items.filter((row) => row.customerId === 1)
    expect(orphans.length).toBeGreaterThan(0)
    expect(orphans.every((row) => row.customer?.name === undefined)).toBe(true)
    const others = result.items.filter((row) => row.customerId !== 1)
    expect(others.every((row) => row.customer?.name !== undefined)).toBe(true)
  })

  test("without getMany, any other failure still fails the read", async () => {
    const { orders, customerService } = setup({ customers: { getMany: false } })
    customerService.service.get = () =>
      Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "No")))
    await expect(orders.listWith(page, { signal: signal(), warn: () => {} }, ["customer.name"])).rejects.toThrow("No")
  })

  test("a snapshot is shown without a fetch, and fields it lacks are read", async () => {
    const { orders, customerService } = setup({ snapshot: true })
    const copied = await orders.listWith(page, { signal: signal() }, ["customer.name"])
    expect(copied.items[0]?.customer).toEqual({ name: "Copia 1" })
    expect(customerService.calls.getMany).toBe(0)
    const fuller = await orders.listWith(page, { signal: signal() }, ["customer.email"])
    expect(customerService.calls.getMany).toBe(1)
    expect(typeof fuller.items[0]?.customer?.email).toBe("string")
  })

  test("known records aren't read again, and a resource the session can't read isn't", async () => {
    const { orders, customers, customerService } = setup()
    const all = await customers.service.getMany!([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], { signal: signal() })
    customerService.calls.getMany = 0
    await orders.listWith(
      page,
      { signal: signal(), known: (_resource, id) => all.find((row) => String(row.id) === id) },
      ["customer.name"],
    )
    expect(customerService.calls.getMany).toBe(0)
    const hidden = await orders.listWith(page, { signal: signal(), canRead: () => false }, ["customer.name"])
    expect(hidden.items[0]?.customer).toBeUndefined()
  })

  test("columns, fields, filters and paths read the relations", () => {
    const { orders } = setup()
    const columns = Object.fromEntries(orders.columns().map((column) => [column.key, column]))
    expect(columns.customer?.relation).toMatchObject({ name: "customer", key: "customerId" })
    expect(columns.customer?.label).toBe("Cliente")
    expect(columns["customer.country.name"]).toMatchObject({ relationPath: "country.name", kind: ColumnKind.text })
    expect(columns["customer.email"]?.sortField).toBeUndefined()
    expect(columns.tags?.label).toBe("Etiquetas")
    const fields = Object.fromEntries(orders.fields(FormStage.create).map((field) => [field.key, field]))
    expect(fields.customerId).toMatchObject({ kind: FieldKind.resource, multiple: false, create: true })
    expect(fields.tagIds).toMatchObject({ kind: FieldKind.resource, multiple: true })
    expect(fields.lines).toMatchObject({ kind: FieldKind.rows, label: "Líneas" })
    expect(fields.lines?.fields?.map((field) => field.key)).toEqual(["product", "quantity"])
    expect(fields.address).toMatchObject({ kind: FieldKind.object })
    expect(fields.address?.fields?.map((field) => field.label)).toEqual(["Calle", "City"])
    expect(orders.filters()[0]).toMatchObject({ key: "customerId", kind: FilterKind.resource, label: "Cliente" })
    expect(orders.paths.tab(12, "lines")).toBe("/rel-orders/12/lines")
    expect(orders.match("/rel-orders/12/lines")).toEqual({ screen: ResourceScreen.detail, id: "12", tab: "lines" })
    expect(orders.match("/rel-orders/12/nope")).toBeUndefined()
  })

  test("children saved with their parent, and who shows a resource's records", () => {
    expect(
      childChanges(
        [{ id: 1, quantity: 3 }, { quantity: 1 }],
        [
          { id: 1, quantity: 2 },
          { id: 2, quantity: 5 },
        ],
        (row) => row.id,
      ),
    ).toEqual({ create: [{ quantity: 1 }], update: [{ id: 1, quantity: 3 }], remove: [2] })
    const { customers, orders } = setup()
    expect(dependentsOf(customers).filter((entry) => entry.resource === orders)).toEqual([
      { resource: orders, relation: "customer" },
    ])
  })
})
