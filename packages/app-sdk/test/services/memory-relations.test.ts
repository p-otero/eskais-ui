import { expect, test } from "vitest"
import { z } from "zod"

import {
  defineResource,
  memoryService,
  numberField,
  relationField,
  textField,
  type CallContext,
  type Page,
  type Query,
} from "../../src/index.ts"

const people = defineResource("memory-people", {
  one: "Person",
  other: "People",
  service: memoryService({
    rows: [
      { id: 7, name: "Ana", phone: "600" },
      { id: 9, name: "Marc", phone: "601" },
    ],
  }),
  title: (row) => row.name,
  fields: { id: numberField(), name: textField({ required: true }), phone: textField() },
})

const makeOrders = () =>
  defineResource("memory-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService({
      rows: [
        { id: 1, note: "First", customer: { id: 7, name: "Ana" }, watchers: [{ id: 9, name: "Marc" }] },
        { id: 2, note: "Second", customer: null, watchers: [] },
      ],
    }),
    title: (row) => row.note,
    fields: {
      id: numberField(),
      note: textField({ required: true }),
      customer: relationField(() => people, { show: "name", input: "customer_id", nullable: true }),
      watchers: relationField(() => people, { show: "name", input: "watcher_ids", multiple: true }),
    },
  })

type Backend = {
  create(body: Readonly<Record<string, unknown>>, context: CallContext): Promise<unknown>
  update(id: number, body: Readonly<Record<string, unknown>>, context: CallContext): Promise<unknown>
  get(id: number, context: CallContext): Promise<unknown>
  list(query: Query, context: CallContext): Promise<Page<{ id: number }>>
}

const context = () => ({ signal: new AbortController().signal, session: undefined })

test("a save that names a related record by id gives the row its copy, as a backend does", async () => {
  const service: Backend = makeOrders().service
  const created = await service.create({ note: "Third", customer_id: 9, watcher_ids: [7] }, context())
  expect(created).toMatchObject({ customer: { id: 9, name: "Marc" }, watchers: [{ id: 7, name: "Ana" }] })
  expect(created).not.toHaveProperty("customer_id")
  expect(await service.update(1, { customer_id: 9 }, context())).toMatchObject({
    customer: { id: 9, name: "Marc" },
    watchers: [{ id: 9, name: "Marc" }],
  })
  expect(await service.update(1, { customer_id: null }, context())).toMatchObject({ customer: null })
  expect(await service.update(1, { note: "Same" }, context())).toMatchObject({ customer: null })
})

test("a related record that isn't there fails at the field that names it", async () => {
  const service: Backend = makeOrders().service
  await expect(service.update(1, { customer_id: 99 }, context())).rejects.toMatchObject({
    error: { fields: [{ path: "customer_id" }] },
  })
  expect(await service.get(1, context())).toMatchObject({ customer: { id: 7 } })
})

test("a filter by the id a body sends finds the rows that carry the record", async () => {
  const service: Backend = makeOrders().service
  const idsOf = async (filter: Record<string, unknown>) => {
    const page = await service.list({ filter, sort: [], size: 10, position: { page: 1 } }, context())
    return page.items.map((row) => row.id)
  }
  expect(await idsOf({ customer_id: 7 })).toEqual([1])
  expect(await idsOf({ customer_id: [7, 9] })).toEqual([1])
  expect(await idsOf({ watcher_ids: 9 })).toEqual([1])
  expect(await idsOf({ customer_id: 7, note: "Second" })).toEqual([])
})

test("a service with a schema of its own carries what that schema says, and an id it had keeps its copy", async () => {
  const order = z.object({ id: z.number(), customer: z.object({ id: z.number(), phone: z.string() }) })
  const held = { id: 7, phone: "an older one" }
  const service: Backend = defineResource("memory-schema-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows: [{ id: 1, customer: held }] }),
    title: (row) => String(row.id),
    fields: {
      id: numberField(),
      customer: relationField(() => people, { show: "phone", input: "customer_id" }),
    },
  }).service
  expect(await service.update(1, { customer_id: 7 }, context())).toEqual({ id: 1, customer: held })
  expect(await service.update(1, { customer_id: 9 }, context())).toEqual({
    id: 1,
    customer: { id: 9, phone: "601" },
  })
})
