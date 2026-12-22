import {
  defineAction,
  defineResource,
  defineValues,
  FormStage,
  memoryRouter,
  memoryService,
  MoneyUnits,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text, choice, money } from "@/components/ui/fields"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceList } from "@/components/ui/resource-list"
import { ResourcePage } from "@/components/ui/resource-page"
import { Stat, StatGroup, StatGroupNarrow, StatLabel, StatValue } from "@/components/ui/stat"

import { axeViolations } from "./axe"

const TOTAL = "total"

const agent = createAgent()

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const Status = { pending: "pending", paid: "paid" } as const
const order = z.object({
  id: z.number(),
  number: z.string(),
  status: z.enum(Status),
  total: z.number(),
})
function shop() {
  const service = memoryService(order, {
    rows: [
      { id: 1, number: "SO-1", status: Status.pending, total: 120 },
      { id: 2, number: "SO-2", status: Status.paid, total: 80 },
      { id: 3, number: "SO-3", status: Status.pending, total: 45 },
    ],
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number" }),
      status: choice(defineValues({ pending: "Pending", paid: "Paid" }), {
        label: "Status",
        required: true,
        filter: true,
      }),
      total: money({ label: "Total", required: true, units: MoneyUnits.major, currency: "USD" }),
    },
  })
  const markPaid = defineAction(orders, {
    id: "orders.markPaid",
    label: "Mark as paid",
    can: ({ row }) => (row?.status === Status.paid ? { allowed: false, reason: "It's already paid." } : true),
    run: () => Promise.resolve(),
  })
  const cancel = defineAction(orders, {
    id: "orders.cancel",
    label: "Cancel order",
    confirm: { tone: "destructive", description: "Cancels it" },
    run: () => Promise.resolve(),
  })
  return { orders, actions: [markPaid, cancel] }
}

function Layer({ children, router = memoryRouter("/") }: { children: ReactNode; router?: RouterAdapter }) {
  return (
    <DataLayer client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} router={router}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
}

const buttons = () =>
  within(document.querySelector<HTMLElement>("[data-slot=page-header-actions]")!)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent)

describe("a resource's pages by default", () => {
  test("the list has one toolbar, and a press on a row or its title's link opens the record", async () => {
    const user = userEvent.setup({ delay: null })
    const router = memoryRouter("/orders")
    const { orders, actions } = shop()
    const { container } = render(
      <Layer router={router}>
        <ResourcePage resource={orders} rowActions={actions} bulkActions={[]} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Orders" })
    const link = await within(table).findByRole("link", { name: "SO-1" })
    expect(link.getAttribute("href")).toContain("/orders/1")
    expect(screen.getByRole("button", { name: "Add filter: Status" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Save view" })).toBeNull()
    expect(screen.queryByRole("combobox", { name: /views/iu })).toBeNull()
    expect(await axeViolations(container)).toEqual([])
    await user.click(within(table).getByText("$45.00"))
    await waitFor(() => expect(router.location().pathname).toBe("/orders/3"))
  })

  test("the first action is the record's main button, and past three the rest go in a menu with the destructive ones last", async () => {
    const user = userEvent.setup({ delay: null })
    const { orders, actions } = shop()
    render(
      <Layer>
        <ResourceDetail resource={orders} id={1} actions={actions} />
      </Layer>,
    )
    await screen.findByRole("heading", { name: "SO-1" })
    expect(buttons()).toEqual(["Mark as paid", "Edit", "More actions"])
    await user.click(screen.getByRole("button", { name: "More actions" }))
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Cancel order", "Delete"])
  })

  test("a primary action that can't run gives its place to Edit, and the menu refuses an agent with why", async () => {
    const { orders, actions } = shop()
    render(
      <Layer>
        <ResourceDetail resource={orders} id={2} actions={actions} />
      </Layer>,
    )
    await screen.findByRole("heading", { name: "SO-2" })
    expect(buttons()).toEqual(["Edit", "More actions"])
    await act(() => agent.act({ steps: [{ ref: "More actions", action: "setOpen", args: [true] }] }))
    const menu = agent.snapshot().find((entry) => entry.label === "More actions")
    expect(menu?.buttons).toEqual(["Mark as paid: It's already paid.", "Cancel order", "Delete"])
    const refused = await act(() =>
      agent.act({
        steps: [{ ref: "More actions", action: "press", args: ["Mark as paid: It's already paid."] }],
      }),
    )
    expect(refused.ok).toBe(false)
  })

  test("a field whose column is an amount asks for it in the column's currency", async () => {
    const { orders } = shop()
    expect(orders.formFields(FormStage.create).find((field) => field.key === TOTAL)).toMatchObject({
      kind: "currency",
      currency: "USD",
    })
    render(
      <Layer>
        <ResourceForm resource={orders} draft={false} />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Total" })).toBeTruthy()
    expect(screen.getByText("$")).toBeTruthy()
  })

  test("a card list keeps its filters in a sheet on a narrow screen", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("47.5rem"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const user = userEvent.setup({ delay: null })
    const { orders } = shop()
    render(
      <Layer>
        <ResourceList resource={orders} />
      </Layer>,
    )
    await screen.findByText("SO-1")
    expect(screen.queryByRole("button", { name: "Add filter: Status" })).toBeNull()
    await user.click(screen.getByRole("button", { name: "Orders filters" }))
    const sheet = await screen.findByRole("dialog")
    expect(within(sheet).getByText("Status")).toBeTruthy()
  })
})

test("a stat group's `narrow` turns the cards into rows on a narrow screen only when asked", () => {
  const stat = (
    <Stat>
      <StatLabel>Revenue</StatLabel>
      <StatValue>$12</StatValue>
    </Stat>
  )
  const { rerender } = render(<StatGroup>{stat}</StatGroup>)
  expect(screen.getByRole("list").className).not.toContain("narrow:divide-y")
  rerender(<StatGroup narrow={StatGroupNarrow.rows}>{stat}</StatGroup>)
  expect(screen.getByRole("list").className).toContain("narrow:divide-y")
})
