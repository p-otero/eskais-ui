import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  Aggregate,
  Compare,
  defineDashboard,
  defineMetric,
  MetricFormat,
  TimeBucket,
  LimitLevel,
  TileKind,
  type MetricOptions,
} from "../../src/entry/features.ts"
import { aggregateRows } from "../../src/metric/aggregate.ts"
import {
  choiceField,
  createSession,
  data,
  datetimeField,
  defineResource,
  defineValues,
  memoryService,
  numberField,
  restService,
  ActionRefusedError,
  type ResourceCan,
  type ResourceService,
} from "../../src/index.ts"
import { denied } from "../decisions.ts"

const OrderStatus = { open: "open", paid: "paid", void: "void" } as const

const order = z.object({
  id: z.number(),
  tenantId: z.string(),
  status: z.enum(OrderStatus),
  total: z.number(),
  cost: z.number(),
  createdAt: z.string(),
})
type Order = z.infer<typeof order>

const now = Date.UTC(2026, 11, 12, 12)
const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString()

const rows: Order[] = [
  { id: 1, tenantId: "acme", status: "paid", total: 100, cost: 40, createdAt: daysAgo(1) },
  { id: 2, tenantId: "acme", status: "paid", total: 50, cost: 20, createdAt: daysAgo(3) },
  { id: 3, tenantId: "acme", status: "open", total: 30, cost: 10, createdAt: daysAgo(3) },
  { id: 4, tenantId: "acme", status: "void", total: 70, cost: 5, createdAt: daysAgo(10) },
  { id: 5, tenantId: "acme", status: "paid", total: 80, cost: 30, createdAt: daysAgo(9) },
  { id: 6, tenantId: "globex", status: "paid", total: 999, cost: 1, createdAt: daysAgo(2) },
]

const Permission = { ordersRead: "orders.read" } as const
const finance = createSession({ user: { id: 3 }, permissions: [Permission.ordersRead] })
const onlyFinance: ResourceCan<Order> = {
  list: ({ has }) => has(Permission.ordersRead) || { allowed: false, reason: "Only finance reads orders." },
}

function orders(
  service: ResourceService<Order, number> = memoryService<Order, number>(order, { rows }),
  can?: ResourceCan<Order>,
) {
  return defineResource<Order>()("orders", {
    one: "Order",
    other: "Orders",
    schema: order,
    service,
    title: (row) => row.tenantId,
    fields: {
      id: data(z.number()),
      status: choiceField(defineValues({ open: "Open", paid: "Paid", void: "Void" }), { required: true, filter: true }),
      total: numberField({ required: true }),
      createdAt: datetimeField({ filter: true }),
    },
    filters: { tenantId: data(z.string()) },
    ...(can === undefined ? {} : { can }),
  })
}

const signal = () => new AbortController().signal

describe("aggregateRows", () => {
  test("counts, sums, averages and finds the least and most, over the rows that match", () => {
    const paid = { status: "paid", tenantId: "acme" }
    expect(aggregateRows(rows, { aggregate: Aggregate.count, filter: paid })).toMatchObject({ value: 3, count: 3 })
    expect(aggregateRows(rows, { aggregate: Aggregate.sum, field: "total", filter: paid }).value).toBe(230)
    expect(aggregateRows(rows, { aggregate: Aggregate.avg, field: "total", filter: paid }).value).toBeCloseTo(76.67, 2)
    expect(aggregateRows(rows, { aggregate: Aggregate.min, field: "total", filter: paid }).value).toBe(50)
    expect(aggregateRows(rows, { aggregate: Aggregate.max, field: "total", filter: paid }).value).toBe(100)
  })

  test("nothing to average or compare is null, and a sum of nothing is 0", () => {
    const none = { status: "none" }
    expect(aggregateRows(rows, { aggregate: Aggregate.avg, field: "total", filter: none }).value).toBeNull()
    expect(aggregateRows(rows, { aggregate: Aggregate.max, field: "total", filter: none }).value).toBeNull()
    expect(aggregateRows(rows, { aggregate: Aggregate.sum, field: "total", filter: none }).value).toBe(0)
  })

  test("groups by a field and buckets a date field, filling every step of the range", () => {
    const grouped = aggregateRows(rows, {
      aggregate: Aggregate.sum,
      field: "total",
      filter: { tenantId: "acme" },
      groupBy: "status",
    })
    expect(grouped.groups).toEqual([
      { group: "open", value: 30 },
      { group: "paid", value: 230 },
      { group: "void", value: 70 },
    ])
    const series = aggregateRows(rows, {
      aggregate: Aggregate.count,
      filter: { tenantId: "acme" },
      bucket: { field: "createdAt", unit: TimeBucket.day },
      range: { field: "createdAt", from: daysAgo(4), to: new Date(now).toISOString() },
    })
    expect(series.value).toBe(3)
    expect(series.series).toEqual([
      { bucket: "2026-12-08", value: 0 },
      { bucket: "2026-12-09", value: 2 },
      { bucket: "2026-12-10", value: 0 },
      { bucket: "2026-12-11", value: 1 },
      { bucket: "2026-12-12", value: 0 },
    ])
  })

  test("weeks start on Monday and months on the first, in UTC", () => {
    const weekly = aggregateRows(rows, {
      aggregate: Aggregate.count,
      filter: {},
      bucket: { field: "createdAt", unit: TimeBucket.week },
    })
    expect(weekly.series?.map((point) => point.bucket)).toEqual(["2026-11-30", "2026-12-07"])
    const monthly = aggregateRows(rows, {
      aggregate: Aggregate.count,
      filter: {},
      bucket: { field: "createdAt", unit: TimeBucket.month },
    })
    expect(monthly.series).toEqual([{ bucket: "2026-12-01", value: 6 }])
  })
})

const seats = (limit: MetricOptions<Order, Record<string, unknown>, number>["limit"]) =>
  defineMetric(orders(), {
    id: "orders",
    aggregate: Aggregate.count,
    ...(limit === undefined ? {} : { limit }),
  }).load({
    now,
  })

describe("defineMetric", () => {
  test("computes in the browser without the service's aggregate, over the period, compared with the one before", async () => {
    const revenue = defineMetric(orders(), {
      id: "revenue",
      aggregate: Aggregate.sum,
      field: "total",
      filter: { status: "paid", tenantId: "acme" },
      period: { field: "createdAt", days: 7 },
      compare: Compare.previousPeriod,
      format: MetricFormat.currency,
      currency: "USD",
      target: 300,
    })
    const value = await revenue.load({ now })
    expect(value).toMatchObject({ id: "revenue", value: 150, previous: 80, count: 2, truncated: false, target: 300 })
    expect(value.change).toBeCloseTo(0.875)
    expect(value.progress).toBeCloseTo(0.5)
    expect(value.formatted).toBe("$150.00")
    expect(value.range).toEqual({ from: daysAgo(7), to: new Date(now).toISOString() })
  })

  test("a limit, given or read as it loads, gives the usage and a tone from 80% and at 100%", async () => {
    expect(await seats(10)).toMatchObject({ limit: 10, level: LimitLevel.under })
    const count = (await seats(undefined)).value ?? 0
    expect(await seats(count)).toMatchObject({ limit: count, usage: 1, level: LimitLevel.reached })
    const plan = vi.fn((context: { signal: AbortSignal }) => Promise.resolve(context.signal.aborted ? 0 : count + 1))
    const near = await seats(plan)
    expect(near).toMatchObject({ limit: count + 1, level: LimitLevel.near })
    expect(near.usage).toBeCloseTo(count / (count + 1))
    expect(plan).toHaveBeenCalledOnce()
    expect(await seats(() => null)).not.toHaveProperty("limit")
    expect(await seats(0)).toMatchObject({ limit: 0, usage: null, level: LimitLevel.reached })
  })

  test("asks the service's aggregate when it has one", async () => {
    const service = memoryService<Order, number>(order, { rows })
    const aggregate = vi.fn(() => Promise.resolve({ value: 7, count: 7 }))
    const metric = defineMetric(orders({ ...service, aggregate }), { id: "all", aggregate: Aggregate.count })
    expect((await metric.load({ now })).value).toBe(7)
    expect(aggregate).toHaveBeenCalledWith(
      expect.objectContaining({ aggregate: Aggregate.count, filter: {} }),
      expect.objectContaining({ signal: expect.any(AbortSignal) as unknown }),
    )
  })

  test("refuses a session that can't list the resource, with why", async () => {
    const viewer = createSession({ user: { id: 1 } })
    const metric = defineMetric(orders(undefined, onlyFinance), { id: "count", aggregate: Aggregate.count })
    expect(metric.check({ session: finance })).toMatchObject({ kind: "allowed" })
    expect(metric.check({ session: viewer })).toEqual(denied("Only finance reads orders."))
    const failure: unknown = await metric.load({ session: viewer }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ActionRefusedError)
    expect(failure).toMatchObject({
      action: "count",
      decision: { reason: expect.stringContaining("Only finance") as unknown },
    })
  })

  test("links to the list filtered as it counts, the period only where the resource filters on it", () => {
    const metric = defineMetric(orders(), {
      id: "paid",
      aggregate: Aggregate.count,
      filter: { status: "paid", tenantId: "acme" },
      period: { field: "createdAt", days: 7 },
    })
    const url = new URL(metric.url({ now }), "https://app.test")
    expect(url.pathname).toBe("/orders")
    expect(url.searchParams.get("status")).toBe("paid")
    expect(url.searchParams.get("tenantId")).toBe("acme")
    expect(url.searchParams.get("createdAt")).toContain("2026-12-05")
  })

  test("formats percents and numbers in the locale, and a missing value as a dash", () => {
    const share = defineMetric(orders(), { id: "share", aggregate: Aggregate.avg, field: "total", format: "percent" })
    expect(share.format(0.425)).toBe("42.5%")
    expect(share.format(null)).toBe("–")
    expect(defineMetric(orders(), { id: "n", aggregate: Aggregate.count }).format(1234.5)).toBe("1,234.5")
  })

  test("a series or a comparison without a period is a mistake", () => {
    expect(() => defineMetric(orders(), { id: "bad", aggregate: Aggregate.count, timeBucket: TimeBucket.day })).toThrow(
      /needs a period/u,
    )
  })
})

describe("defineDashboard", () => {
  test("lays out tiles by their metrics' shape, and leaves out what the session can't read", async () => {
    const resource = orders(undefined, onlyFinance)
    const count = defineMetric(resource, { id: "count", aggregate: Aggregate.count })
    const byStatus = defineMetric(resource, { id: "byStatus", aggregate: Aggregate.count, groupBy: "status" })
    const daily = defineMetric(resource, {
      id: "daily",
      aggregate: Aggregate.count,
      period: { field: "createdAt", days: 7 },
      timeBucket: TimeBucket.day,
    })
    const dashboard = defineDashboard({ id: "sales", metrics: [count, byStatus, daily] })
    expect(dashboard.tiles({ session: finance }).map((tile) => [tile.metric.id, tile.kind, tile.span])).toEqual([
      ["count", TileKind.stat, 1],
      ["byStatus", TileKind.bars, 2],
      ["daily", TileKind.line, 2],
    ])
    const values = await dashboard.load({ now, session: finance })
    expect(values.count?.value).toBe(6)
    expect(values.daily?.series).toHaveLength(8)
    const reader = createSession({ user: { id: 2 } })
    expect(dashboard.tiles({ session: reader })).toEqual([])
    expect(dashboard.checkMetric("count", { session: reader })).toEqual(denied())
    expect(dashboard.checkMetric("nope")).toEqual(denied(expect.stringContaining("count")))
    expect(() => defineDashboard({ id: "x", metrics: [count], layout: [{ metric: "daily" }] })).toThrow(/daily/u)
  })
})

function client(answer: unknown, status = 200) {
  const calls: URL[] = []
  const service = restService<Order, number>("/api/orders", {
    aggregate: true,
    fetch: (input) => {
      calls.push(new URL(String(input), "https://app.test"))
      return Promise.resolve(Response.json(answer, { status }))
    },
  })
  return { calls, service }
}

describe("the aggregate request", () => {
  test("restService asks the list with the filter and the aggregate parameter, and reads the answer", async () => {
    const { calls, service } = client({ value: 230, count: 3, groups: [{ group: "paid", value: 230 }] })
    const revenue = defineMetric(orders(service), {
      id: "revenue",
      aggregate: Aggregate.sum,
      field: "total",
      filter: { status: "paid" },
      groupBy: "status",
    })
    const value = await revenue.load({ now })
    expect(value).toMatchObject({ value: 230, count: 3, groups: [{ group: "paid", value: 230 }] })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.pathname).toBe("/api/orders")
    expect(calls[0]?.searchParams.get("status")).toBe("paid")
    const spec: unknown = JSON.parse(calls[0]?.searchParams.get("aggregate") ?? "null")
    expect(spec).toEqual({ fn: "sum", field: "total", groupBy: "status" })
  })

  test("a backend's refusal reaches the caller with its kind and sentence", async () => {
    const refused = client({ title: "Forbidden", status: 403, detail: "Not yours." }, 403)
    await expect(
      refused.service.aggregate!({ aggregate: Aggregate.count, filter: {} }, { signal: signal() }),
    ).rejects.toMatchObject({ error: { kind: "forbidden", message: "Not yours." } })
  })
})
