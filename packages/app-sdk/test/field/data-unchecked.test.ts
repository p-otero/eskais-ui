import { describe, expect, expectTypeOf, test } from "vitest"

import { checkApp } from "../../src/app/check-app.ts"
import {
  createSession,
  type CreateInput,
  data,
  defineApp,
  defineResource,
  defineView,
  Hidden,
  HttpMethod,
  type ListFilter,
  memoryRouter,
  memoryService,
  recordSchema,
  restService,
  type Row,
  translate,
} from "../../src/index.ts"
import { FilterKind } from "../../src/core/constants.ts"
import { RefusalSubject } from "../../src/core/refusal.ts"
import { filterableKeys } from "../../src/next/server/handler-route.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import { rowSchema } from "../../src/openapi/json-schema.ts"
import { isNamedAs } from "../../src/resource/seen-record.ts"
import { validate } from "../../src/resource/schema.ts"
import { runContract, backendContract } from "../../src/testing/backend-contract.ts"
import { operationNamed, paramsOf } from "../openapi/document-reader.ts"
import { choice, date, flag, number, relation, tags, text } from "./shown-fields.ts"

type Reasons = { readonly refund?: string }

const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: restService("/api/orders"),
  title: (row) => row.code,
  fields: {
    id: number(),
    code: text({ label: "Code", required: true }),
    reasons: data<Reasons>(),
    note: data<string | undefined>(),
  },
  filters: {
    customer_id: number(),
    placed_on: date(),
    region: text({ can: ({ has }) => has("orders.region") || Hidden }),
    labels: tags(),
    late: flag({ label: "Late" }),
    over: number({ filter: { allLabel: "Any" } }),
  },
})

const visitsWith = (id: ReturnType<typeof data<number>>) =>
  defineResource("visits", {
    one: "Visit",
    other: "Visits",
    service: restService("/api/visits"),
    title: () => "",
    fields: { id },
  })

describe("data with a type alone", () => {
  test("types the row and is in no body", () => {
    expectTypeOf<Row<typeof orders>["reasons"]>().toEqualTypeOf<Reasons>()
    expectTypeOf<Row<typeof orders>>().toExtend<{ note?: string | undefined }>()
    expectTypeOf<{ id: number; code: string; reasons: Reasons }>().toExtend<Row<typeof orders>>()
    expectTypeOf<CreateInput<typeof orders>>().not.toHaveProperty("reasons")
    const untyped = data()
    expectTypeOf<Row<{ "~types": { row: { a: (typeof untyped)["~types"]["value"] } } }>["a"]>().toBeUnknown()
  })

  test("takes whatever the backend sent, and passes it on as it came", async () => {
    const schema = recordSchema({ id: number(), reasons: data<Reasons>() })
    const records = [...[{ refund: "Closed" }, "text", null, 7].map((reasons) => ({ id: 1, reasons })), { id: 1 }]
    const results = await Promise.all(records.map((record) => validate(schema, record)))
    expect(results).toEqual(records.map((value) => ({ value })))
  })

  test("is described as unknown, and no document promises it", () => {
    const schema = rowSchema(orders)
    expect(schema).toHaveProperty("properties.reasons", { readOnly: true })
    expect(schema).toHaveProperty("required", ["id", "code"])
  })

  test("a generated row leaves it out rather than make one up", async () => {
    const drafts = defineResource("drafts", {
      one: "Draft",
      other: "Drafts",
      service: memoryService({ count: 1 }),
      title: () => "",
      fields: { id: number(), reasons: data<Reasons>() },
    })
    const { items } = await drafts.service.list(
      { filter: {}, sort: [], size: 5, position: { page: 1 }, search: "" },
      { signal: new AbortController().signal },
    )
    expect(items).toEqual([{ id: 1 }])
  })

  test("the contract holds with it, whatever it is and when it's missing", async () => {
    const rows = [
      { id: 1, code: "A", reasons: { refund: "Closed" } },
      { id: 2, code: "B", reasons: [1] },
      { id: 3, code: "C" },
    ]
    const cases = backendContract(defineApp({ resources: [orders] }), {
      fetch: (request) => {
        const { pathname } = new URL(request.url)
        if (request.method !== HttpMethod.get) return Promise.resolve(Response.json({}))
        const one = rows.find((row) => pathname === `/api/orders/${String(row.id)}`)
        return Promise.resolve(Response.json(one ?? { items: rows, total: rows.length }))
      },
    })
    const reads = cases.filter(({ name }) => /\brows?\b/iu.test(name))
    expect(reads.length).toBeGreaterThan(0)
    expect(
      (await runContract(reads)).flatMap(({ name, problem }) => (problem === undefined ? [] : [`${name}: ${problem}`])),
    ).toEqual([])
  })

  test("check asks an id for its type, and no other", () => {
    expect(checkApp(defineApp({ resources: [visitsWith(data<number>())] }))).toMatchObject([
      { code: "unchecked-id", resource: "visits", key: "id" },
    ])
    expect(checkApp(defineApp({ resources: [orders] })).map(({ code }) => code)).not.toContain("unchecked-id")
  })
})

function opened(search: string) {
  const view = defineView(orders)
  view.attach({ router: memoryRouter(`/orders${search}`) })
  return view.getSnapshot().state.filter
}

describe("a filter with no label", () => {
  test("has no control and no words, unlike one with a label or that says how it filters", () => {
    expect(orders.filters().map(({ key, kind }) => [key, kind])).toEqual([
      ["late", FilterKind.boolean],
      ["over", FilterKind.numberRange],
    ])
    translate(orders, "es", {
      one: "Pedido",
      other: "Pedidos",
      fields: { code: "Código", late: "Con retraso", over: "Más de" },
    })
  })

  test("a relation keeps its control, named by its resource", () => {
    const refunds = defineResource("refunds", {
      one: "Refund",
      other: "Refunds",
      service: restService("/api/refunds"),
      title: () => "",
      fields: { id: number() },
      filters: { order: relation(() => orders, { show: "code", input: "order_id" }) },
    })
    expect(refunds.filters().map(({ key, label }) => [key, label])).toEqual([["order_id", "Order"]])
  })

  test("is one value of its type, never a range", () => {
    expectTypeOf<ListFilter<typeof orders>["customer_id"]>().toEqualTypeOf<number | undefined>()
    expectTypeOf<ListFilter<typeof orders>["placed_on"]>().toEqualTypeOf<string | undefined>()
    expectTypeOf<ListFilter<typeof orders>["over"]>().not.toEqualTypeOf<number | undefined>()
  })

  test("an address gives it as its type says, and drops what isn't", () => {
    expect(opened("?customer_id=7&placed_on=2026-12-22&region=007&labels=new")).toEqual({
      customer_id: 7,
      placed_on: "2026-12-22",
      region: "007",
      labels: "new",
    })
    expect(opened("?customer_id=seven&placed_on=soon")).toEqual({})
  })

  test("one whose text is a number is read by its function", () => {
    const levels = defineResource("levels", {
      one: "Level",
      other: "Levels",
      service: restService("/api/levels"),
      title: () => "",
      fields: { id: number() },
      filters: { level: choice([{ value: 1, label: "One" }]) },
    })
    const view = defineView(levels)
    view.attach({ router: memoryRouter("/levels?level=1") })
    expect(levels.filters()).toEqual([])
    expect(view.getSnapshot().state.filter).toEqual({ level: 1 })
  })

  test("the backend takes it, its `can` still hides it, and the document gives its type", () => {
    expect(filterableKeys(orders, {}).has("customer_id")).toBe(true)
    const named = (session: ReturnType<typeof createSession>) =>
      isNamedAs(RefusalSubject.filter, orders, "region", session)
    expect(named(createSession({ user: {}, permissions: [] }))).toBe(false)
    expect(named(createSession({ user: {}, permissions: ["orders.region"] }))).toBe(true)
    const document = openApiDocument(defineApp({ resources: [orders] }), { info: { title: "Shop", version: "1" } })
    const params = paramsOf(operationNamed(document, "orders_list"))
    expect(params.find(({ name }) => name === "customer_id")?.schema).toEqual({ type: "number" })
  })
})
