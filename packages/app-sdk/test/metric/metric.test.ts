import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  Aggregate,
  aggregateRows,
  claimTenants,
  Compare,
  createSession,
  defineDashboard,
  defineMetric,
  definePermissions,
  defineResource,
  defineTenant,
  HttpMethod,
  isOneOf,
  memoryService,
  MetricFormat,
  AppActionRefusedError,
  ResourceAction,
  restService,
  TenantLocation,
  TileKind,
  TimeBucket,
  type ResourceService,
  type Session,
} from "../../src/index.ts"
import { resourceHandler } from "../../src/next/server/index.ts"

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

function orders(service: ResourceService<Order, number> = memoryService<Order, number>(order, { rows })) {
  return defineResource<Order>()({
    key: "orders",
    schema: order,
    service,
    columns: [{ key: "status" }, { key: "total" }, { key: "createdAt" }],
    fields: [{ key: "status" }, { key: "total" }, { key: "createdAt" }],
    filters: [{ key: "status" }, { key: "createdAt", as: "dateRange" }],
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
    const viewer = createSession({
      user: { id: 1 },
      can: (use) => use !== ResourceAction.list || { allowed: false, reason: "Only finance reads orders." },
    })
    const metric = defineMetric(orders(), { id: "count", aggregate: Aggregate.count })
    expect(metric.check({ session: viewer })).toEqual({ allowed: false, reason: "Only finance reads orders." })
    const failure: unknown = await metric.load({ session: viewer }).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(AppActionRefusedError)
    expect(failure).toMatchObject({ action: "count", reason: expect.stringContaining("Only finance") as unknown })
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
    expect(url.searchParams.has("tenantId")).toBe(false)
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
    const resource = orders()
    const count = defineMetric(resource, { id: "count", aggregate: Aggregate.count })
    const byStatus = defineMetric(resource, { id: "byStatus", aggregate: Aggregate.count, groupBy: "status" })
    const daily = defineMetric(resource, {
      id: "daily",
      aggregate: Aggregate.count,
      period: { field: "createdAt", days: 7 },
      timeBucket: TimeBucket.day,
    })
    const dashboard = defineDashboard({ id: "sales", metrics: [count, byStatus, daily] })
    expect(dashboard.tiles().map((tile) => [tile.metric.id, tile.as, tile.span])).toEqual([
      ["count", TileKind.stat, 1],
      ["byStatus", TileKind.bars, 2],
      ["daily", TileKind.line, 2],
    ])
    const values = await dashboard.load({ now })
    expect(values.count?.value).toBe(6)
    expect(values.daily?.series).toHaveLength(8)
    const denied = createSession({ user: { id: 2 }, can: (use) => use !== ResourceAction.list })
    expect(dashboard.tiles({ session: denied })).toEqual([])
    expect(dashboard.checkMetric("count", { session: denied })).toMatchObject({ allowed: false })
    expect(dashboard.checkMetric("nope")).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("count") as unknown,
    })
    expect(() => defineDashboard({ id: "x", metrics: [count], layout: [{ metric: "daily" }] })).toThrow(/daily/u)
  })
})

const permissions = definePermissions({
  operations: { read: "read", write: "write" },
  uses: { [ResourceAction.list]: "read", [ResourceAction.get]: "read", [ResourceAction.update]: "write" },
  roles: (claims: { role: string; tenants: { id: string; name: string }[] }) => claims.role,
  rules: { roles: { viewer: { read: true }, nobody: {} } },
})

const tenants = defineTenant({
  location: { kind: TenantLocation.path },
  ...claimTenants((claims: { tenants: { id: string; name: string }[] }) => claims.tenants),
  field: "tenantId",
})

function server(role = "viewer", service = memoryService<Order, number>(order, { rows })) {
  const claims = { role, tenants: [{ id: "acme", name: "Acme" }] }
  const resource = orders(service)
  const handler = resourceHandler(resource, {
    service,
    tenant: tenants,
    session: ({ tenant }): Session => permissions.session({ user: { id: "u1" }, claims, tenant }),
  })
  const client = restService<Order, number>("/t/acme/api/orders", {
    aggregate: true,
    fetch: async (input, init) => {
      const url = new URL(String(input), "https://app.test")
      const [, , tenant] = url.pathname.split("/")
      const method = init?.method ?? HttpMethod.get
      if (!isOneOf(["GET"] as const, method)) throw new Error(`No ${method}.`)
      return handler[method](new Request(url, init), { params: Promise.resolve({ tenant: tenant ?? "" }) })
    },
  })
  const browser = orders(client)
  return { handler, client, browser, service }
}

describe("the aggregate request", () => {
  test("restService asks resourceHandler, which computes it in the request's tenant", async () => {
    const { browser } = server()
    const revenue = defineMetric(browser, {
      id: "revenue",
      aggregate: Aggregate.sum,
      field: "total",
      filter: { status: "paid" },
      groupBy: "status",
    })
    const value = await revenue.load({ now })
    expect(value).toMatchObject({ value: 230, count: 3, groups: [{ group: "paid", value: 230 }] })
  })

  test("uses the service's own aggregate, scoped to the tenant", async () => {
    const service = memoryService<Order, number>(order, { rows })
    const aggregate = vi.fn((query: { filter: unknown }) =>
      Promise.resolve(aggregateRows(rows, { aggregate: Aggregate.count, filter: query.filter })),
    )
    const { browser } = server("viewer", { ...service, aggregate })
    const value = await defineMetric(browser, { id: "count", aggregate: Aggregate.count }).load({ now })
    expect(value.value).toBe(5)
    expect(aggregate).toHaveBeenCalledWith(expect.objectContaining({ filter: { tenantId: "acme" } }), expect.anything())
  })

  test("a session that can't list is refused, and a hidden or unknown field can't be aggregated", async () => {
    const denied = server("nobody")
    const failure = await denied.client.aggregate!(
      { aggregate: Aggregate.count, filter: {} },
      { signal: signal() },
    ).catch((error: unknown) => error)
    expect(failure).toMatchObject({ error: { kind: "forbidden" } })
    const { client } = server()
    const hidden = await client.aggregate!(
      { aggregate: Aggregate.sum, field: "cost", filter: {} },
      { signal: signal() },
    ).catch((error: unknown) => error)
    expect(hidden).toMatchObject({
      error: { kind: "validation", message: '"cost" can\'t be aggregated in this resource.' },
    })
    const response = await server().handler.GET(new Request("https://app.test/t/acme/api/orders?aggregate=nope"), {
      params: Promise.resolve({ tenant: "acme" }),
    })
    expect(response.status).toBe(422)
  })

  test("a tenant the session isn't in answers 404", async () => {
    const { handler } = server()
    const response = await handler.GET(
      new Request(`https://app.test/t/globex/api/orders?aggregate=${encodeURIComponent('{"fn":"count"}')}`),
      { params: Promise.resolve({ tenant: "globex" }) },
    )
    expect(response.status).toBe(404)
  })
})
