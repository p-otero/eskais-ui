import { Aggregate, Compare, defineDashboard, defineMetric, MetricFormat, TimeBucket } from "@eskais/app-sdk/features"
import { defineResource, defineValues, memoryRouter, memoryService, type RouterAdapter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceDashboard } from "@/components/ui/resource-dashboard"
import { SnapshotTail } from "@/lib/page-step-agent"
import { data, choice, number, text } from "@/components/ui/fields"

const agent = createAgent()
afterEach(cleanup)

const order = z.object({
  id: z.number(),
  status: z.enum(["open", "paid"]),
  total: z.number(),
  createdAt: z.string(),
})
type Order = z.infer<typeof order>

const Permission = { ordersList: "orders.list" } as const

const now = Date.UTC(2026, 11, 12, 12)
const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString()

const rows: Order[] = [
  { id: 1, status: "paid", total: 120, createdAt: daysAgo(1) },
  { id: 2, status: "paid", total: 80, createdAt: daysAgo(2) },
  { id: 3, status: "open", total: 40, createdAt: daysAgo(2) },
  { id: 4, status: "paid", total: 100, createdAt: daysAgo(9) },
]

function sales() {
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService<Order, number>(order, { rows }),
    title: (row) => row.createdAt,
    fields: {
      id: data(z.number()),
      status: choice(defineValues({ open: "Open", paid: "Paid" }), { required: true, filter: true }),
      total: number({ required: true }),
      createdAt: text(),
    },
    can: { list: ({ has }) => has(Permission.ordersList) },
  })
  const revenue = defineMetric(orders, {
    id: "revenue",
    label: "Revenue",
    aggregate: Aggregate.sum,
    field: "total",
    filter: { status: "paid" },
    period: { field: "createdAt", days: 7 },
    compare: Compare.previousPeriod,
    format: MetricFormat.currency,
    currency: "USD",
    target: 400,
  })
  const open = defineMetric(orders, {
    id: "open",
    label: "Open orders",
    aggregate: Aggregate.count,
    filter: { status: "open" },
    limit: 1,
  })
  const byStatus = defineMetric(orders, {
    id: "byStatus",
    label: "By status",
    aggregate: Aggregate.count,
    groupBy: "status",
  })
  const daily = defineMetric(orders, {
    id: "daily",
    label: "Daily orders",
    aggregate: Aggregate.count,
    period: { field: "createdAt", days: 7 },
    timeBucket: TimeBucket.day,
  })
  return defineDashboard({ id: "sales", label: "Sales", metrics: [revenue, open, byStatus, daily] })
}

function Layer({ children, user, router }: { children: ReactNode; user: unknown; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={user}>
      {children}
    </DataLayer>
  )
}

const everyone = { id: 1, permissions: [Permission.ordersList] }

function show(user: unknown = everyone) {
  const router = memoryRouter("/")
  render(
    <Layer user={user} router={router}>
      <ResourceDashboard dashboard={sales()} now={now} />
    </Layer>,
  )
  return { router }
}

describe("ResourceDashboard", () => {
  test("shows each metric's value, change, target and limit, titled by a link to the list it counts", async () => {
    show()
    const figures = screen.getByRole("list", { name: "Sales figures" })
    expect(await within(figures).findByText("$200.00")).toBeTruthy()
    expect(within(figures).getByText("Target $400.00")).toBeTruthy()
    expect(within(figures).getByText(/up 100%/u)).toBeTruthy()
    expect(await within(figures).findByText("1")).toBeTruthy()
    const limit = within(figures).getByText("Limit 1 (100%)").closest("[data-slot=status-pill]")
    expect(limit?.getAttribute("data-tone")).toBe("destructive")
    const link = screen.getByRole("link", { name: "Revenue" })
    expect(link.getAttribute("href")).toBe("/orders?status=paid")
    expect(screen.getByRole("link", { name: "Open orders" }).getAttribute("href")).toBe("/orders?status=open")
    expect(screen.getByRole("heading", { name: "By status" })).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Daily orders" })).toBeTruthy()
  })

  test("leaves out the tiles of a resource the session can't list", () => {
    show({ id: 2 })
    expect(screen.queryByRole("link", { name: "Revenue" })).toBeNull()
    expect(screen.queryByRole("list", { name: "Sales figures" })).toBeNull()
  })

  test("agents read a metric's value by name and open its list", async () => {
    const { router } = show()
    await screen.findByText("$200.00")
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const entries = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== SnapshotTail.more)
    for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    expect(entries.map((entry) => entry.label)).toContain("Sales metrics")

    const read = await agent.act({ steps: [{ ref: "Sales metrics", action: "value", args: ["Revenue"] }] })
    expect(read.ok, read.error?.message).toBe(true)
    expect(read.steps[0]?.result).toMatchObject({
      metric: "revenue",
      value: 200,
      formatted: "$200.00",
      previous: 100,
      change: 1,
      target: 400,
      progress: 0.5,
    })
    const unknown = await agent.act({ steps: [{ ref: "Sales metrics", action: "value", args: ["Profit"] }] })
    expect(unknown.ok).toBe(false)
    expect(unknown.error?.message).toContain("Revenue")

    const opened = await agent.act({ steps: [{ ref: "Sales metrics", action: "open", args: ["open"] }] })
    expect(opened.ok, opened.error?.message).toBe(true)
    expect(router.location()).toMatchObject({ pathname: "/orders", search: "?status=open" })
  })
})
