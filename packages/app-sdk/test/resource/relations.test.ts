import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ColumnKind,
  data,
  defineResource,
  FieldKind,
  FilterKind,
  FormStage,
  groupField,
  hasMany,
  Loaded,
  memoryService,
  numberField,
  relationField,
  relationToField,
  restService,
  RowsMode,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  TextFormat,
  type ResourceService,
} from "../../src/index.ts"
import { springService } from "../../src/entry/spring.ts"
import { childChanges, includeOf, resolveRelations, valueAt } from "../../src/entry/blocks.ts"
import { TargetKind } from "../../src/index.ts"
import { ScreenKind } from "../../src/index.ts"
import { chunkIds } from "../../src/resource/relations.ts"
import { dependentsOf } from "../../src/resource/dependents.ts"
import { listAll } from "../../src/resource/list-all.ts"
import { withoutStaleRelations } from "../../src/resource/relations.ts"
import { signal } from "../fixtures.ts"
import { writesOf } from "../../src/core/service-writes.ts"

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

function setup(options: { customers?: { getMany?: boolean; batchSize?: number }; copied?: boolean } = {}) {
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
  const countries = defineResource("rel-countries", {
    one: "País",
    other: "Países",
    service: countryService.service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField({ label: "Nombre" }),
    },
  })
  const customers = defineResource("rel-customers", {
    one: "Cliente",
    other: "Clientes",
    service: customerService.service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
      email: textField({ required: true, format: TextFormat.email, sortable: true }),
      countryId: relationField(() => countries, { required: true, show: "name", load: true }),
    },
  })
  const tags = defineResource("rel-tags", {
    one: "Etiqueta",
    other: "Etiquetas",
    service: tagService.service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const lines = defineResource("rel-lines", {
    one: "Línea",
    other: "Líneas",
    service: lineService.service,
    title: (row) => row.product,
    fields: {
      id: data(z.number()),
      orderId: numberField({ required: true }),
      product: textField(),
      quantity: numberField({ required: true }),
    },
  })
  const orderRows = Array.from({ length: 25 }, (_, index) => ({
    id: index + 1,
    number: `PO-${String(index + 1)}`,
    customerId: (index % 12) + 1,
    tagIds: [(index % 6) + 1, ((index + 1) % 6) + 1],
    ...(options.copied === true ? { customer: { name: `Copia ${String((index % 12) + 1)}` } } : {}),
  }))
  const orderService = counted(memoryService(order, { rows: orderRows }))
  const orders = defineResource("rel-orders", {
    one: "Pedido",
    other: "Pedidos",
    service: orderService.service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: textField(),
      customerId: relationField(() => customers, {
        required: true,
        show: "name",
        load: true,
        filter: true,
        columns: ["country.name", "email"],
      }),
      tagIds: relationField(() => tags, { required: true, show: "name", load: true, multiple: true }),
      address: groupField(
        {
          street: textField({ label: "Calle" }),
          city: textField(),
        },
        { column: false, loaded: Loaded.detail },
      ),
    },
    related: { lines: hasMany(() => lines, { foreignKey: "orderId", mode: RowsMode.inline }) },
  })
  return { orders, customers, countries, tags, lines, customerService, countryService, tagService, orderService }
}

const hasCustomer = (row: unknown) => valueAt(row, "customer.name") !== undefined
const page = { filter: {}, sort: [], size: 25, position: { page: 1 } }

test("listAll brings the related records its paths read, one request for all its rows", async () => {
  const calls = counted(memoryService(tag, { rows: [{ id: 1, name: "Red" }] }))
  const tags = defineResource("listed-tags", {
    one: "Tag",
    other: "Tags",
    service: calls.service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const item = z.object({ id: z.number(), tagId: z.number() })
  const items = defineResource("tagged-items", {
    one: "Item",
    other: "Items",
    service: memoryService(item, {
      rows: [
        { id: 1, tagId: 1 },
        { id: 2, tagId: 1 },
      ],
    }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      tagId: relationField(() => tags, { required: true, show: "name", load: true }),
    },
  })
  const { rows } = await listAll(items, { signal: signal() }, { paths: ["tag"] })
  expect(rows).toMatchObject([{ tag: { name: "Red" } }, { tag: { name: "Red" } }])
  expect(calls.calls.getMany).toBe(1)
})

test("a row whose relation id changed drops the old record, unless it brings its own", () => {
  const people = defineResource("owners", {
    one: "Owner",
    other: "Owners",
    service: memoryService(tag),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField(),
    },
  })
  const { relations } = defineResource("owned", {
    one: "Pet",
    other: "Pets",
    service: memoryService(z.object({ id: z.number(), ownerId: z.number() }), { rows: [] }),
    title: (row) => String(row.id),
    fields: { id: data(z.number()), ownerId: relationField(() => people, { show: "name", load: true }) },
  })
  const ada = { id: 1, name: "Ada" }
  const before = { id: 7, ownerId: 1, owner: ada }
  expect(withoutStaleRelations(relations, before, { ...before, ownerId: 2 })).toEqual({ id: 7, ownerId: 2 })
  const grace = { id: 2, name: "Grace" }
  const brought = { ...before, ownerId: 2, owner: grace }
  expect(withoutStaleRelations(relations, before, brought)).toBe(brought)
  expect(withoutStaleRelations(relations, before, before)).toBe(before)
})

describe("relations", () => {
  test("a relation shows a field of the other resource, and a wrong one is an error", () => {
    const { orders, customers } = setup()
    expect(orders.columns().map((column) => column.key)).toEqual([
      "number",
      "customerId",
      "customer.country.name",
      "customer.email",
      "tagIds",
    ])
    // @ts-expect-error -- no such field on the customer
    expect(relationField(() => customers, { show: "nope", load: true }).options).toMatchObject({ show: "nope" })
  })

  test("column paths through relations are typed, and a wrong one is an error", () => {
    const { customers } = setup()
    const typed = [
      relationField(() => customers, { show: "name", columns: ["country.name", "email"] }),
      // @ts-expect-error -- no such field on the customer
      relationField(() => customers, { show: "name", columns: ["nope"] }),
      // @ts-expect-error -- no such field on the customer's country
      relationField(() => customers, { show: "name", columns: ["country.nope"] }),
      // @ts-expect-error -- `data` is shown nowhere
      relationField(() => customers, { show: "name", columns: ["id"] }),
      relationToField("rel-customers", customer, { show: "name", columns: ["email"] }),
      // @ts-expect-error -- the row's copy has no such value
      relationToField("rel-customers", customer, { show: "name", columns: ["nope"] }),
    ]
    expect(typed).toHaveLength(6)
  })

  test("the include comes from the paths shown, and services send it", async () => {
    const { orders } = setup()
    expect(includeOf(orders.relations, ["number", "customer.name", "tagIds", "address.city", "customerId"])).toEqual([
      "customer",
      "tag",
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
      "tagIds",
    ])
    expect(result.items).toHaveLength(25)
    expect(result.items[0]).toMatchObject({
      customer: { id: 1 },
      tag: [{ id: 1 }, { id: 2 }],
    })
    expect(valueAt(result.items[0], "customer.country.name")).toBeTypeOf("string")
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
    expect(result.items.every(hasCustomer)).toBe(true)
    expect(warn).toHaveBeenCalledOnce()
    expect(String(warn.mock.calls[0]?.[0])).toContain("has no getMany")
  })

  test("without getMany, a related record that was deleted is left out, as getMany leaves it", async () => {
    const { orders, customerService } = setup({ customers: { getMany: false } })
    await writesOf(customerService.service).remove({ kind: TargetKind.ids, ids: [1] }, { signal: signal() })
    const result = await orders.listWith(page, { signal: signal(), warn: () => {} }, ["customer.name"])
    const orphans = result.items.filter((row) => row.customerId === 1)
    expect(orphans.length).toBeGreaterThan(0)
    expect(orphans.some(hasCustomer)).toBe(false)
    const others = result.items.filter((row) => row.customerId !== 1)
    expect(others.every(hasCustomer)).toBe(true)
  })

  test("without getMany, any other failure still fails the read", async () => {
    const { orders, customerService } = setup({ customers: { getMany: false } })
    customerService.service.get = () =>
      Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.forbidden, "No")))
    await expect(orders.listWith(page, { signal: signal(), warn: () => {} }, ["customer.name"])).rejects.toThrow("No")
  })

  test("a partial copy is shown without a fetch, and fields it lacks are read", async () => {
    const { orders, customerService } = setup({ copied: true })
    const copied = await orders.listWith(page, { signal: signal() }, ["customer.name"])
    expect(copied.items[0]).toMatchObject({ customer: { name: "Copia 1" } })
    expect(valueAt(copied.items[0], "customer")).toEqual({ name: "Copia 1" })
    expect(customerService.calls.getMany).toBe(0)
    const fuller = await orders.listWith(page, { signal: signal() }, ["customer.email"])
    expect(customerService.calls.getMany).toBe(1)
    expect(valueAt(fuller.items[0], "customer.email")).toBeTypeOf("string")
  })

  test("a copy with the country's id reads only the country, once for the page", async () => {
    const { orders, customerService, countryService } = setup()
    const rows = [1, 2, 3].map((id) => ({ id, customerId: id, customer: { id, name: "Copia", countryId: 34 } }))
    const read = await resolveRelations(orders, rows, ["customer.country.name"], { signal: signal() })
    expect(read.map((row) => valueAt(row, "customer.country.name"))).toEqual(["España", "España", "España"])
    expect(customerService.calls.getMany).toBe(0)
    expect(countryService.calls.getMany).toBe(1)
  })

  test("a record the backend sends in the row is shown without a fetch", async () => {
    const { customers, customerService } = setup()
    const sent = z.object({ id: z.number(), customer: z.object({ id: z.number(), name: z.string() }) })
    const invoices = defineResource("rel-invoices", {
      one: "Factura",
      other: "Facturas",
      service: memoryService(sent, { rows: [{ id: 1, customer: { id: 1, name: "Copia 1" } }] }),
      title: (row) => row.customer.name,
      fields: {
        id: data(z.number()),
        customer: relationField(() => customers, { show: "name", input: "customerId", columns: ["email"] }),
      },
    })
    expect(includeOf(invoices.relations, ["customer", "customer.name"])).toEqual([])
    const { items } = await invoices.listWith(page, { signal: signal() }, ["customer"])
    expect(items[0]?.customer).toEqual({ id: 1, name: "Copia 1" })
    expect(customerService.calls).toEqual({ list: 0, get: 0, getMany: 0 })
    const fuller = await invoices.listWith(page, { signal: signal() }, ["customer", "customer.email"])
    expect(valueAt(fuller.items[0], "customer.email")).toBeTypeOf("string")
    expect(customerService.calls).toEqual({ list: 0, get: 0, getMany: 1 })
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
    expect(hidden.items.some(hasCustomer)).toBe(false)
  })

  test("columns, fields, filters and paths read the relations", () => {
    const { orders } = setup()
    const columns = Object.fromEntries(orders.columns().map((column) => [column.key, column]))
    expect(columns.customerId?.relation).toMatchObject({ name: "customer", key: "customerId" })
    expect(columns.customerId?.label).toBe("Cliente")
    expect(columns.customerId?.sortField).toBeUndefined()
    expect(columns["customer.country.name"]).toMatchObject({
      relationPath: "country.name",
      kind: ColumnKind.text,
      label: "Cliente · País · Nombre",
    })
    expect(columns["customer.email"]?.sortField).toBeUndefined()
    expect(columns.tagIds?.label).toBe("Etiquetas")
    const fields = Object.fromEntries(orders.formFields(FormStage.create).map((field) => [field.key, field]))
    expect(fields.customerId).toMatchObject({ kind: FieldKind.resource, multiple: false, create: true })
    expect(fields.tagIds).toMatchObject({ kind: FieldKind.resource, multiple: true })
    expect(fields.lines).toMatchObject({ kind: FieldKind.rows, label: "Líneas" })
    expect(fields.lines?.fields?.map((field) => field.key)).toEqual(["product", "quantity"])
    expect(fields.address).toMatchObject({ kind: FieldKind.object })
    expect(fields.address?.fields?.map((field) => field.label)).toEqual(["Calle", "City"])
    expect(orders.filters()[0]).toMatchObject({ key: "customerId", kind: FilterKind.resource, label: "Cliente" })
    expect(orders.paths.tab(12, "lines")).toBe("/rel-orders/12/lines")
    expect(orders.match("/rel-orders/12/lines")).toEqual({ screen: ScreenKind.detail, id: "12", tab: "lines" })
    expect(orders.match("/rel-orders/12/nope")).toBeUndefined()
  })

  test("a server that sorts by relations sorts the columns that go through one, as the related resource names them", () => {
    const { customers } = setup()
    const service = memoryService(order, { rows: [] })
    const sorted = defineResource("rel-sorted", {
      one: "Pedido",
      other: "Pedidos",
      service: { ...service, capabilities: { ...service.capabilities, relationSort: true } },
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        customerId: relationField(() => customers, { show: "name", load: true, columns: ["email", "country.name"] }),
      },
    })
    const [, email, countryName] = sorted.columns()
    expect(email?.sortField).toBe("customer.email")
    expect(countryName?.sortField).toBeUndefined()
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
