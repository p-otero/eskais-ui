import { QueryClient } from "@tanstack/react-query"
import { cleanup, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  choiceField,
  ColumnKind,
  createSession,
  data,
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  memoryService,
  moneyField,
  MoneyUnits,
  msg,
  numberField,
  relationField,
  restService,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  type ResourceService,
} from "../../src/index.ts"
import { springService } from "../../src/entry/spring.ts"
import { listPage } from "../../src/entry/blocks.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { prefetchScreen } from "../../src/next/server/prefetch.ts"
import { resourceScreen } from "../../src/next/screen.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import { DataLayer, useResource, useResourceList } from "../../src/react/index.ts"
import { useResourceFeed } from "../../src/react/entry/live.ts"
import { resolveRef } from "../openapi/document-reader.ts"
import { signal } from "../fixtures.ts"

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const OrderStatus = { paid: "paid", pending: "pending" } as const
const order = z.object({ id: z.number(), code: z.string(), status: z.enum(OrderStatus), amount: z.number() })
type Order = z.infer<typeof order>
const summary = z.object({
  amount: z.number(),
  byStatus: z.object({ paid: z.number(), pending: z.number() }),
})
type Summary = z.infer<typeof summary>

const rows: Order[] = Array.from({ length: 30 }, (_, index) => ({
  id: index + 1,
  code: `A-${String(index + 1)}`,
  status: index % 3 === 0 ? OrderStatus.pending : OrderStatus.paid,
  amount: 10,
}))

const summed = (matching: readonly Order[]): Summary => ({
  amount: matching.reduce((sum, row) => sum + row.amount, 0),
  byStatus: {
    paid: matching.filter((row) => row.status === OrderStatus.paid).length,
    pending: matching.filter((row) => row.status === OrderStatus.pending).length,
  },
})

const all = { filter: {}, sort: [], size: 5, position: { page: 1 } } as const

const ordersOf = (service: ResourceService<Order, number>) =>
  defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.code,
    fields: {
      id: data(z.number()),
      code: textField(),
      status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
      amount: numberField({ required: true }),
    },
    summary: {
      schema: summary,
      line: msg("orders.open"),
      stats: { "byStatus.pending": numberField(), amount: moneyField({ currency: "EUR", units: MoneyUnits.major }) },
      totals: { amount: "amount" },
    },
  })

const memoryOrders = () => ordersOf(memoryService<Order, number>(order, { rows, summary: summed }))

const answering =
  (body: unknown): typeof fetch =>
  () =>
    Promise.resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }))

async function summaryIn(body: unknown) {
  const orders = ordersOf(restService<Order, number>("/api/orders", { fetch: answering(body) }))
  return (await listPage(orders, all, { signal: signal() })).summary
}

function wrapperOf(client = new QueryClient()) {
  const app = defineApp()
  const user = { name: "Ana" }
  return ({ children }: { children: ReactNode }) => (
    <DataLayer client={client} app={app} user={user}>
      {children}
    </DataLayer>
  )
}

describe("a list's summary", () => {
  test("is what memoryService makes of every row that matches, not of the page", async () => {
    const page = await listPage(
      memoryOrders(),
      { ...all, filter: { status: OrderStatus.pending } },
      { signal: signal() },
    )
    expect(page.items).toHaveLength(5)
    expect(page.summary).toEqual({ amount: 100, byStatus: { paid: 0, pending: 10 } })
  })

  test("is the answer's `summary`, or what it says beside the rows", async () => {
    const beside = { items: rows.slice(0, 1), total: 1, ...summed(rows) }
    const within = { items: rows.slice(0, 1), summary: summed(rows), took: 12 }
    expect(await summaryIn(beside)).toEqual(summed(rows))
    expect(await summaryIn(within)).toEqual(summed(rows))
  })

  test("comes beside a Spring page's content", async () => {
    const body = { content: rows.slice(0, 1), totalElements: 30, totalPages: 6, number: 0, ...summed(rows) }
    const orders = ordersOf(springService<Order, number>("/api/orders", { fetch: answering(body) }))
    expect(await listPage(orders, all, { signal: signal() })).toMatchObject({ total: 30, summary: summed(rows) })
  })

  test("that doesn't match its schema is left out with a warning, and the rows stay", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const body = { items: rows.slice(0, 2), amount: "a lot" }
    const orders = ordersOf(restService<Order, number>("/api/orders", { fetch: answering(body) }))
    const page = await listPage(orders, all, { signal: signal() })
    expect(page.items).toHaveLength(2)
    expect(page).not.toHaveProperty("summary")
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('The summary of "orders"'))
  })

  test("a resource that doesn't declare one drops it", async () => {
    const plain = defineResource("plain-orders", {
      one: "Order",
      other: "Orders",
      service: restService<Order, number>("/api/orders", { fetch: answering({ items: rows, secret: 1 }) }),
      title: (row) => row.code,
      fields: {
        id: data(z.number()),
        code: textField(),
        status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
        amount: numberField({ required: true }),
      },
    })
    expect(await listPage(plain, all, { signal: signal() })).toEqual({ items: rows })
    expect(plain.summary()).toBeUndefined()
  })
})

describe("useResourceList and useResourceFeed", () => {
  test("give the summary typed by its schema, with the page it came with", async () => {
    const orders = memoryOrders()
    const { result } = renderHook(
      () => ({ list: useResourceList(orders), feed: useResourceFeed(orders, { size: 5 }) }),
      { wrapper: wrapperOf() },
    )
    expect(result.current.list.summary).toBeUndefined()
    await waitFor(() => expect(result.current.list.summary).toEqual(summed(rows)))
    await waitFor(() => expect(result.current.feed.summary?.amount).toBe(300))
    expectTypeOf(result.current.list.summary).toEqualTypeOf<Summary | undefined>()
    expectTypeOf(result.current.feed.summary).toEqualTypeOf<Summary | undefined>()
    result.current.list.setState({ filter: { status: OrderStatus.paid } })
    await waitFor(() => expect(result.current.list.summary?.byStatus).toEqual({ paid: 20, pending: 0 }))
  })

  test("a resource without one types it as undefined, and its fields are checked", () => {
    const plain = defineResource<Order>()("untyped-orders", {
      one: "Order",
      other: "Orders",
      service: memoryService<Order, number>(order),
      title: (row) => row.code,
      fields: {
        id: data(z.number()),
        code: textField(),
        status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
        amount: numberField({ required: true }),
      },
    })
    expectTypeOf<
      ReturnType<typeof useResourceList<Order, number, Record<string, unknown>>>["summary"]
    >().toEqualTypeOf<undefined>()
    const wrong = () =>
      defineResource<Order>()("wrong-orders", {
        one: "Order",
        other: "Orders",
        service: memoryService<Order, number>(order),
        title: (row) => row.code,
        fields: {
          id: data(z.number()),
          code: textField(),
          status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
          amount: numberField({ required: true }),
        },
        // @ts-expect-error -- `byStatus.lost` isn't one of the summary's fields
        summary: { schema: summary, stats: { "byStatus.lost": numberField() } },
      })
    expect(wrong).toBeTypeOf("function")
    expect(plain.options.summary).toBeUndefined()
  })
})

describe("its words", () => {
  test("come from the declaration, then the catalog under fields.summary", () => {
    const english = defineLocale("en-GB", {
      base: en,
      messages: {
        orders: { open: "{amount} in all" },
        resources: { orders: { fields: { "summary.byStatus.pending": "Waiting" } } },
      },
    })
    const words = memoryOrders().in(english).summary()!
    expect(words.line(summed(rows))).toBe("300 in all")
    expect(words.stats.map(({ label, kind }) => ({ label, kind }))).toEqual([
      { label: "Waiting", kind: ColumnKind.number },
      { label: "Amount", kind: ColumnKind.currency },
    ])
    expect(words.totals).toEqual({ amount: "amount" })
  })
})

test("amounts in minor units read as people see them in the sentence, for agents too", () => {
  const bills = defineResource<Order>()("bills", {
    one: "Bill",
    other: "Bills",
    service: memoryService<Order, number>(order),
    title: (row) => row.code,
    fields: {
      id: data(z.number()),
      code: textField({ column: false }),
      status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true, column: false }),
      amount: moneyField({ required: true, units: MoneyUnits.minor, currency: "EUR" }),
    },
    summary: { schema: summary, line: "{amount, number} in all", totals: { amount: "amount" } },
  })
  expect(bills.summary()?.line({ amount: 123450 })).toBe("1,234.5 in all")
  expect(bills.summary()?.shown({ amount: 1234, byStatus: { paid: 2 } })).toEqual({
    amount: 12.34,
    byStatus: { paid: 2 },
  })
})

test("a line written in place takes the summary's fields too", () => {
  const invoices = defineResource<Order>()("invoices", {
    one: "Invoice",
    other: "Invoices",
    service: memoryService<Order, number>(order),
    title: (row) => row.code,
    fields: {
      id: data(z.number()),
      code: textField(),
      status: choiceField(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
      amount: numberField({ required: true }),
    },
    summary: { schema: summary, line: "{amount, number} in all" },
  })
  expect(invoices.summary()?.line({ amount: 1200 })).toBe("1,200 in all")
})

describe("on the server", () => {
  test("resourceHandler answers the summary, and only what the schema declares", async () => {
    const orders = memoryOrders()
    const service = memoryService<Order, number>(order, {
      rows,
      summary: (matching) => ({ ...summed(matching), margin: 0.4 }),
    })
    const { GET } = resourceHandler(orders, { service })
    const answer = await GET(new Request("http://app.test/api/orders?size=5"), { params: Promise.resolve({}) })
    expect(await answer.json()).toMatchObject({ total: 30, summary: summed(rows) })
    const again = await GET(new Request("http://app.test/api/orders"), { params: Promise.resolve({}) })
    expect(await again.text()).not.toContain("margin")
  })

  test("the prefetch leaves it in the page the list reads", async () => {
    const orders = memoryOrders()
    const client = new QueryClient()
    await prefetchScreen(client, resourceScreen(orders, "/orders")!, {
      session: createSession({ user: { name: "Ana" } }),
    })
    const list = vi.spyOn(orders.service, "list")
    const { result } = renderHook(() => useResourceList(orders), { wrapper: wrapperOf(client) })
    expect(result.current.summary).toEqual(summed(rows))
    expect(list).not.toHaveBeenCalled()
  })

  test("the OpenAPI document describes it beside the rows", () => {
    const document = openApiDocument({ resources: [memoryOrders()] }, { info: { title: "S", version: "1" } })
    expect(resolveRef(document, "#/components/schemas/orders_summary")).toMatchObject({
      properties: { amount: { type: "number" }, byStatus: { type: "object" } },
    })
    const answer = JSON.stringify(document.paths["/api/orders"])
    expect(answer).toContain('"summary":{"$ref":"#/components/schemas/orders_summary"}')
    // Spec: the rows under any key `read` takes, and a summary under its name or beside them.
    for (const key of ["items", "data", "content", "summary"]) expect(answer).toContain(`"required":["${key}"]`)
    expect(answer).toContain('"required":["summary"]},{"$ref":"#/components/schemas/orders_summary"}')
  })
})

describe("useResource's refresh", () => {
  const customer = z.object({ id: z.number(), name: z.string() })
  const invoice = z.object({ id: z.number(), code: z.string(), customerId: z.number() })

  function invoices() {
    const customers = defineResource("refresh-customers", {
      one: "Customer",
      other: "Customers",
      service: memoryService<z.infer<typeof customer>, number>(customer, { rows: [{ id: 1, name: "Ada" }] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField(),
      },
    })
    const service = memoryService<z.infer<typeof invoice>, number>(invoice, {
      rows: [{ id: 7, code: "F-7", customerId: 1 }],
    })
    const resource = defineResource("refresh-invoices", {
      one: "Invoice",
      other: "Invoices",
      service,
      title: (row) => row.code,
      fields: {
        id: data(z.number()),
        code: textField(),
        customerId: relationField(() => customers, { required: true, show: "name", load: true }),
      },
    })
    return { resource, service }
  }

  test("reads the record again every interval, its relations included", async () => {
    const { resource, service } = invoices()
    const { result } = renderHook(
      () => ({
        plain: useResource(resource, 7, { refresh: { interval: 20 } }),
        shown: useResource(resource, 7, { paths: ["customer"], refresh: { interval: 20 } }),
      }),
      { wrapper: wrapperOf() },
    )
    await waitFor(() => expect(result.current.shown.row).toMatchObject({ customer: { name: "Ada" } }))
    await service.update(7, { code: "F-8" }, { signal: signal() })
    await waitFor(() => expect(result.current.plain.row?.code).toBe("F-8"))
    await waitFor(() => expect(result.current.shown.row?.code).toBe("F-8"))
  })

  test("doesn't poll without an interval of its own", async () => {
    const { resource, service } = invoices()
    const get = vi.spyOn(service, "get")
    const { result } = renderHook(() => useResource(resource, 7), { wrapper: wrapperOf() })
    await waitFor(() => expect(result.current.row?.code).toBe("F-7"))
    await new Promise((resolve) => {
      setTimeout(resolve, 60)
    })
    expect(get).toHaveBeenCalledTimes(1)
  })

  test("a rate-limited poll keeps the record and waits as long as the server says", async () => {
    const { resource, service } = invoices()
    const get = vi.spyOn(service, "get")
    const { result } = renderHook(() => useResource(resource, 7, { refresh: { interval: 20 } }), {
      wrapper: wrapperOf(),
    })
    await waitFor(() => expect(result.current.row?.code).toBe("F-7"))
    get.mockRejectedValue(
      new ServiceFailure(
        serviceError(ServiceErrorKind.server, "Slow down.", { status: 429, retryAt: Date.now() + 60_000 }),
      ),
    )
    const before = get.mock.calls.length
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThan(before))
    const limited = get.mock.calls.length
    await new Promise((resolve) => {
      setTimeout(resolve, 100)
    })
    expect(get.mock.calls.length).toBe(limited)
    expect(result.current.row?.code).toBe("F-7")
    expect(result.current.error).toBeUndefined()
  })
})
