import {
  data,
  defineAction,
  defineBulkAction,
  defineResource,
  defineValues,
  Hidden,
  memoryRouter,
  memoryService,
  ResourceAction,
  ResourceFormMode,
  ServiceErrorKind,
  serviceError,
  SortDirection,
  type CanAnswer,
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

import { choice, text } from "@/components/ui/fields"
import { RelatedList } from "@/components/ui/resource-related-list"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceScreen } from "@/components/ui/resource-screen"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { axeViolations } from "./axe"

const agent = createAgent()

afterEach(cleanup)

const status = defineValues({ open: "Open", paid: "Paid" })
const Status = { open: "open", paid: "paid" } as const
const order = z.object({
  id: z.number(),
  number: z.string(),
  customer: z.string(),
  status: z.enum(Status),
})
type Verbs = Partial<Record<ResourceAction, CanAnswer>>

function shop({ verbs = {}, count = 3 }: { verbs?: Verbs; count?: number } = {}) {
  const service = memoryService(order, {
    rows: Array.from({ length: count }, (_, index) => ({
      id: index + 1,
      number: `SO-${index + 1}`,
      customer: index % 2 === 0 ? "Acme" : "Birch",
      status: Status.open,
    })),
    versioned: true,
  })
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => row.number,
    heading: (row) => `Order ${row.number}`,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number", sortable: true, required: true }),
      customer: text({ label: "Customer", required: true, filter: true }),
      status: choice(status, { label: "Status", filter: true, form: false }),
    },
    defaultSort: [{ field: "number", direction: SortDirection.desc }],
    can: verbs,
    messages: { conflict: (_row, current) => `${current?.customer ?? "Someone"} changed it first.` },
  })
  const refund = defineAction(orders, { id: "orders.refund", label: "Refund", run: () => Promise.resolve() })
  const cancel = defineAction(orders, {
    id: "orders.cancel",
    label: "Cancel order",
    confirm: { tone: "destructive", description: "Cancels it" },
    run: () => Promise.resolve(),
  })
  const ship = (answer: CanAnswer) =>
    defineBulkAction(orders, {
      id: "orders.ship",
      label: "Mark as shipped",
      can: () => answer,
      each: () => Promise.resolve(),
    })
  return { service, orders, refund, cancel, ship }
}

function Layer({ children, router = memoryRouter("/orders") }: { children: ReactNode; router?: RouterAdapter }) {
  return (
    <DataLayer client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} router={router}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

const headerButtons = () =>
  within(document.querySelector<HTMLElement>("[data-slot=page-header-actions]")!)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? button.textContent)

const toUser = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 })

describe("a list shows what the app declares", () => {
  test("by default: a heading, New, the search, the filters, the table and its pages, and nothing else", async () => {
    const { orders } = shop()
    const { container } = render(
      <Layer>
        <ResourcePage resource={orders} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Orders" })
    await within(table).findByRole("link", { name: "SO-1" })
    expect(screen.getByRole("heading", { level: 1, name: "Orders" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "New order" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Export|Columns|Import|view/iu })).toBeNull()
    expect(document.querySelector("[data-slot=resource-table-toolbar]")).toBeNull()
    expect(within(table).queryAllByRole("checkbox")).toEqual([])
    expect(within(table).queryByRole("button", { name: /^Actions for/u })).toBeNull()
    expect(within(table).queryByRole("columnheader", { name: "Actions" })).toBeNull()
    expect(await axeViolations(container)).toEqual([])
  })

  test("the columns menu, the saved views, the export and the bulk Delete show once declared", async () => {
    const { orders } = shop()
    // Spec: the tools load apart, so React asks a test to await the render.
    await act(async () => {
      render(
        <Layer>
          <ResourcePage resource={orders} columnMenu savedViews exporter bulkActions={[ResourceAction.remove]} />
        </Layer>,
      )
    })
    const table = await screen.findByRole("table", { name: "Orders" })
    expect(await screen.findByRole("button", { name: "Columns" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeTruthy()
    const user = toUser()
    await user.click(await within(table).findByRole("checkbox", { name: "Select SO-1" }))
    expect(await screen.findByRole("button", { name: "Delete" })).toBeTruthy()
  })

  test("Edit and Delete are in the row's menu when rows open no page of their own", async () => {
    const { orders } = shop()
    render(
      <Layer>
        <ResourcePage resource={orders} detail={false} />
      </Layer>,
    )
    await toUser().click(await screen.findByRole("button", { name: "Actions for SO-1" }))
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Edit", "Delete"])
  })

  test("a row's menu has the app's actions, and the resource's own that are listed", async () => {
    const { orders, refund } = shop()
    render(
      <Layer>
        <ResourceTable resource={orders} rowActions={[refund, ResourceAction.remove]} />
      </Layer>,
    )
    await toUser().click(await screen.findByRole("button", { name: "Actions for SO-1" }))
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual(["Refund", "Delete"])
  })
})

describe("Hidden, per verb", () => {
  test("leaves New, Edit, Delete and Export out, where false shows New off", async () => {
    const hidden = shop({ verbs: { create: Hidden, update: Hidden, remove: Hidden, export: Hidden } })
    render(
      <Layer>
        <ResourcePage
          resource={hidden.orders}
          exporter
          rowActions={[ResourceAction.update, ResourceAction.remove]}
          bulkActions={[ResourceAction.remove]}
        />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Orders" })
    await within(table).findByRole("link", { name: "SO-1" })
    expect(screen.queryByRole("button", { name: /New|Export|Actions for/u })).toBeNull()
    expect(within(table).queryAllByRole("checkbox")).toEqual([])
    cleanup()
    render(
      <Layer>
        <ResourcePage resource={shop({ verbs: { create: false } }).orders} />
      </Layer>,
    )
    expect((await screen.findByRole("button", { name: "New order" })).getAttribute("aria-disabled")).toBe("true")
  })

  test("rows are selected only while the session sees a bulk action", async () => {
    const { orders, ship } = shop()
    const { rerender } = render(
      <Layer>
        <ResourceTable resource={orders} bulkActions={[ship(Hidden)]} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Orders" })
    await within(table).findByRole("link", { name: "SO-1" })
    expect(within(table).queryAllByRole("checkbox")).toEqual([])
    rerender(
      <Layer>
        <ResourceTable resource={orders} bulkActions={[ship(true)]} />
      </Layer>,
    )
    expect(await screen.findByRole("checkbox", { name: "Select SO-1" })).toBeTruthy()
  })

  test("a record's page has no Edit or Delete, and its form's address is the forbidden page", async () => {
    const { orders } = shop({ verbs: { create: Hidden, update: Hidden, remove: Hidden } })
    const router = memoryRouter("/orders/1")
    render(
      <Layer router={router}>
        <ResourceScreen resource={orders} />
      </Layer>,
    )
    await screen.findByRole("heading", { level: 1, name: "Order SO-1" })
    expect(screen.queryByRole("button", { name: /Edit|Delete/u })).toBeNull()
    act(() => {
      router.navigate("/orders/new")
    })
    expect(await screen.findByRole("heading", { level: 1, name: "You don't have access to this page." })).toBeTruthy()
    act(() => {
      router.navigate("/orders/1/edit")
    })
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull())
    expect(await screen.findByRole("heading", { level: 1, name: "You don't have access to this page." })).toBeTruthy()
  })

  test("an agent's step on a hidden verb fails with why, and nothing changes", async () => {
    const { orders, service } = shop({ verbs: { create: Hidden } })
    render(
      <Layer>
        <ResourcePage resource={orders} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Orders" })
    const step = { ref: "Orders records", action: "create", args: [{ values: { number: "SO-9", customer: "Acme" } }] }
    const refused = await act(() => agent.act({ steps: [step] }))
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("You don't have permission")
    expect(service.rows()).toHaveLength(3)
  })
})

describe("a record's page", () => {
  test("has its heading, the first action as the main button, and Edit and Delete beside it", async () => {
    const { orders, refund } = shop()
    render(
      <Layer>
        <ResourceDetail resource={orders} id={1} actions={[refund]} subtitle="customer" />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { level: 1, name: "Order SO-1" })).toBeTruthy()
    expect(headerButtons()).toEqual(["Refund", "Edit", "Delete"])
    expect(document.querySelector("[data-slot=page-header-description]")?.textContent).toBe("Acme")
  })

  test("shows the sections in the order given, under real headings, and what comes after", async () => {
    const { orders } = shop()
    const { container } = render(
      <Layer>
        <ResourceDetail
          resource={orders}
          id={1}
          sections={[{ fields: ["customer", "number"] }, { title: "State", fields: ["status"] }]}
          after={(row) => <p>After {row.number}</p>}
        />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { level: 2, name: "State" })).toBeTruthy()
    expect(screen.getAllByRole("term").map((term) => term.textContent)).toEqual(["Customer", "Number", "Status"])
    expect(screen.getByText("After SO-1")).toBeTruthy()
    expect(await axeViolations(container)).toEqual([])
  })

  test("a read that failed offers a retry; only a 404 says it doesn't exist", async () => {
    const { orders, service } = shop()
    const read = vi.spyOn(service, "get")
    read.mockRejectedValueOnce(serviceError(ServiceErrorKind.server, "Busy", { status: 500, retryable: false }))
    render(
      <Layer>
        <ResourceDetail resource={orders} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("Couldn't load this order")).toBeTruthy()
    expect(screen.queryByText("This order doesn't exist.")).toBeNull()
    await toUser().click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { level: 1, name: "Order SO-1" })).toBeTruthy()
    cleanup()
    render(
      <Layer>
        <ResourceDetail resource={orders} id={99} />
      </Layer>,
    )
    expect(await screen.findByText("This order doesn't exist.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })

  test("deleting one says which", async () => {
    const { orders } = shop()
    const router = memoryRouter("/orders/1")
    render(
      <Layer router={router}>
        <ResourceScreen resource={orders} />
      </Layer>,
    )
    const user = toUser()
    await user.click(await screen.findByRole("button", { name: "Delete" }))
    const dialog = await screen.findByRole("alertdialog")
    await user.click(within(dialog).getByRole("button", { name: "Delete" }))
    expect((await screen.findAllByText("SO-1 deleted")).length).toBeGreaterThan(0)
    expect(router.location().pathname).toBe("/orders")
  })
})

describe("RelatedList", () => {
  test("is a heading and the first records that match, each a link", async () => {
    const { orders } = shop({ count: 9 })
    const router = memoryRouter("/customers/1")
    render(
      <Layer router={router}>
        <RelatedList resource={orders} title="Recent orders" filter={{ customer: "Acme" }} size={2} />
      </Layer>,
    )
    const section = await screen.findByRole("region", { name: "Recent orders" })
    await within(section).findByRole("link", { name: "SO-9" })
    expect(
      within(section)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["SO-9", "SO-7"])
    expect(router.location()).toMatchObject({ pathname: "/customers/1", search: "" })
    await toUser().click(within(section).getByRole("link", { name: "SO-9" }))
    expect(router.location().pathname).toBe("/orders/9")
  })
})

test("a page's forms open at their own address", async () => {
  const { orders } = shop()
  const router = memoryRouter("/orders")
  render(
    <Layer router={router}>
      <ResourcePage resource={orders} form={ResourceFormMode.page} />
    </Layer>,
  )
  await toUser().click(await screen.findByRole("button", { name: "New order" }))
  expect(router.location().pathname).toBe("/orders/new")
  expect(await screen.findByRole("form", { name: "New order" })).toBeTruthy()
})
