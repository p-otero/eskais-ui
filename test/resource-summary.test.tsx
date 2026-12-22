import de from "@eskais/app-sdk/locales/de.json"
import en from "@eskais/app-sdk/locales/en.json"
import {
  defineLocale,
  defineResource,
  defineValues,
  defineView,
  memoryRouter,
  memoryService,
  MoneyUnits,
  type Resource,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { DataTable } from "@/components/ui/data-table"
import { data, text, choice, money, number } from "@/components/ui/fields"
import { ResourceList } from "@/components/ui/resource-list"
import { ResourceTable } from "@/components/ui/resource-table"

import { axeViolations } from "./axe"

const PENDING = "pending"

afterEach(cleanup)

const order = z.object({ id: z.number(), code: z.string(), status: z.enum(["paid", "pending"]), amount: z.number() })
type Order = z.infer<typeof order>
const summary = z.object({ count: z.number(), pending: z.number(), amount: z.number() })

const english = defineLocale("en-GB", {
  base: en,
  messages: {
    resources: {
      orders: {
        one: "Order",
        other: "Orders",
        summary: "{pending} of {count} orders wait for payment",
        fields: { summary: { pending: "Waiting for payment" } },
      },
    },
  },
})

const rows: Order[] = Array.from({ length: 30 }, (_, index) => ({
  id: index + 1,
  code: `A-${String(index + 1)}`,
  status: index % 3 === 0 ? "pending" : "paid",
  amount: 10,
}))

function ordersOf(latency = 0) {
  return defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService<Order, number>(order, {
      rows,
      latency,
      summary: (matching) => ({
        count: matching.length,
        pending: matching.filter((row) => row.status === PENDING).length,
        amount: matching.reduce((sum, row) => sum + row.amount, 0),
      }),
    }),
    title: (row) => row.code,
    fields: {
      id: data(z.number()),
      code: text(),
      status: choice(defineValues({ paid: "Paid", pending: "Pending" }), { required: true }),
      amount: money({ required: true, units: MoneyUnits.major, currency: "EUR" }),
    },
    summary: { schema: summary, stats: { pending: number() }, totals: { amount: "amount" } },
  })
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/orders")} locale={english}>
      {children}
    </DataLayer>
  )
}

const totalsRow = () => screen.getByRole("row", { name: /^(?:Select |)?Total/u })
const viewOf = (resource: Resource<Order, number>) => defineView(resource, { size: 10 })

describe("ResourceTable with a summary", () => {
  test("shows its sentence, its figures and a row of totals over every row that matches", async () => {
    const { container } = render(
      <Layer>
        <ResourceTable resource={ordersOf()} pageSize={10} />
      </Layer>,
    )
    expect(await screen.findByText("10 of 30 orders wait for payment")).toBeTruthy()
    expect(screen.getByText("Waiting for payment")).toBeTruthy()
    expect(within(totalsRow()).getByRole("rowheader", { name: "Total" })).toBeTruthy()
    expect(within(totalsRow()).getByText("€300.00")).toBeTruthy()
    expect(await axeViolations(container)).toEqual([])
  })

  test("names its totals row in the layer's language", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <DataLayer client={client} router={memoryRouter("/orders")} locale={defineLocale("de-DE", { base: de })}>
        <ResourceTable resource={ordersOf()} pageSize={10} />
      </DataLayer>,
    )
    expect(await screen.findByRole("rowheader", { name: "Summe" })).toBeTruthy()
  })

  test("follows the filter with its page, and keeps the last one while the next loads", async () => {
    const orders = ordersOf(20)
    const view = viewOf(orders)
    render(
      <Layer>
        <ResourceTable resource={orders} view={view} />
      </Layer>,
    )
    await screen.findByText("10 of 30 orders wait for payment")
    act(() => {
      view.setState({ filter: { status: "paid" } })
    })
    expect(screen.getByText("10 of 30 orders wait for payment")).toBeTruthy()
    expect(await screen.findByText("0 of 20 orders wait for payment")).toBeTruthy()
    expect(within(totalsRow()).getByText("€200.00")).toBeTruthy()
  })

  test("keeps its place while the first page loads", async () => {
    const { container } = render(
      <Layer>
        <ResourceTable resource={ordersOf(20)} />
      </Layer>,
    )
    const placeholder = container.querySelector('[data-slot="resource-summary"]')
    expect(placeholder?.getAttribute("aria-busy")).toBe("true")
    expect(container.querySelector('[data-slot="data-table-totals"] [data-slot="skeleton-line"]')).not.toBeNull()
    await waitFor(() => expect(container.querySelector('[data-slot="resource-summary"][aria-busy]')).toBeNull())
  })

  test("an agent reads it in the page, and filters it with the table's own actions", async () => {
    const agent = createAgent()
    const orders = ordersOf()
    const view = viewOf(orders)
    render(
      <Layer>
        <ResourceTable resource={orders} view={view} />
      </Layer>,
    )
    await screen.findByText("10 of 30 orders wait for payment")
    const searched = await act(() => agent.act({ steps: [{ ref: "Orders list", action: "search", args: ["A-1"] }] }))
    expect(searched.ok, searched.error?.message).toBe(true)
    expect(await screen.findByText("5 of 11 orders wait for payment")).toBeTruthy()
  })
})

describe("ResourceList with a summary", () => {
  test("shows the totals among the figures, since it has no columns", async () => {
    render(
      <Layer>
        <ResourceList resource={ordersOf()} />
      </Layer>,
    )
    expect(await screen.findByText("10 of 30 orders wait for payment")).toBeTruthy()
    expect(screen.getByText("€300.00")).toBeTruthy()
  })
})

describe("DataTable's totals", () => {
  const columns = [
    { id: "code", header: "Code", cell: (row: Order) => row.code },
    { id: "amount", header: "Amount", cell: (row: Order) => row.amount, align: "end" as const },
  ]
  const table = (shown: readonly Order[], totals: Record<string, number>) => (
    <DataTable
      label="Orders"
      rows={shown}
      columns={columns}
      getRowId={(row) => String(row.id)}
      totals={totals}
      labels={{ totals: "Sum" }}
    />
  )

  test("sit under their columns, and the first names the row unless it has a figure", () => {
    const { rerender } = render(table(rows.slice(0, 2), { amount: 20 }))
    expect(screen.getByRole("row", { name: "Sum 20" })).toBeTruthy()
    rerender(table(rows.slice(0, 2), { code: 2, amount: 20 }))
    expect(screen.queryByRole("rowheader")).toBeNull()
    expect(screen.getByRole("row", { name: "2 20" })).toBeTruthy()
  })

  test("aren't there without rows", () => {
    render(table([], { amount: 0 }))
    expect(screen.queryByText("Sum")).toBeNull()
  })
})
