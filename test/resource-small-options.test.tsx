import en from "@eskais/app-sdk/locales/en.json"
import {
  belongsTo,
  defineLocale,
  defineNav,
  defineResource,
  hasMany,
  memoryRouter,
  memoryService,
  msg,
  navItem,
  readOnlyService,
  ResourceAction,
  RowsMode,
  type AnyResource,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { NavScreen } from "@/components/ui/nav-screen"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceTable } from "@/components/ui/resource-table"

import { axeViolations } from "./axe"

afterEach(cleanup)

const customer = z.object({ id: z.number(), name: z.string() })
const order = z.object({ id: z.number(), code: z.string(), customerId: z.number(), paid: z.boolean() })
const note = z.object({ id: z.number(), orderId: z.number(), text: z.string() })
type Customer = z.infer<typeof customer>
type Order = z.infer<typeof order>
type Note = z.infer<typeof note>

const english = defineLocale("en-GB", {
  base: en,
  messages: {
    orders: { paid: "Paid in full" },
    resources: {
      orders: { one: "Order", other: "Orders", remove: "Delete order", confirmRemoveButton: "Yes, delete it" },
      notes: { one: "Note", other: "Notes" },
    },
  },
})

const customers = defineResource<Customer>()({
  key: "customers",
  label: { one: "Customer", other: "Customers" },
  schema: customer,
  service: memoryService<Customer, number>(customer, { rows: [{ id: 1, name: "Ada" }] }),
})

const notes = defineResource<Note>()({
  key: "notes",
  schema: note,
  title: (row) => row.text,
  service: memoryService<Note, number>(note, {
    rows: [
      { id: 1, orderId: 7, text: "Called the customer" },
      { id: 2, orderId: 8, text: "Another order's" },
    ],
  }),
})

type OrdersOptions = {
  readOnly?: boolean
  mode?: RowsMode
  link?: boolean
  can?: (action: string, row?: Order) => boolean
}

function ordersOf({ readOnly = false, mode, link, can }: OrdersOptions = {}) {
  const service = memoryService<Order, number>(order, {
    rows: [
      { id: 7, code: "A-7", customerId: 1, paid: true },
      { id: 8, code: "A-8", customerId: 1, paid: false },
    ],
  })
  return defineResource<Order>()({
    key: "orders",
    schema: order,
    title: (row) => row.code,
    service: readOnly ? readOnlyService(service) : service,
    relations: {
      customer: belongsTo(() => customers, { key: "customerId" }),
      notes: hasMany(() => notes, { foreignKey: "orderId", ...(mode === undefined ? {} : { mode }) }),
    },
    columns: [
      { key: "code" },
      { key: "customer", ...(link === undefined ? {} : { link }) },
      { key: "paid", cell: (row) => (row.paid ? msg("orders.paid") : "—") },
    ],
    ...(can ? { can } : {}),
  })
}

function Layer({ children, path = "/orders" }: { children: ReactNode; path?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter(path)} locale={english}>
      {children}
    </DataLayer>
  )
}

function renderTable(resource: AnyResource) {
  return render(
    <Layer>
      <ResourceTable resource={resource} />
    </Layer>,
  )
}

const removesOnlyPaid = (action: string, row?: Order) =>
  action === ResourceAction.remove ? row?.paid === true : action !== ResourceAction.update

describe("ResourceTable's actions column", () => {
  test("isn't there when opening the row, which the title links to, is all it would offer", async () => {
    renderTable(ordersOf({ readOnly: true }))
    expect(await screen.findByRole("link", { name: "A-7" })).toBeTruthy()
    expect(screen.queryByRole("columnheader", { name: "Actions" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Actions for A-7" })).toBeNull()
  })

  test("stays when one of the rows shown allows something", async () => {
    renderTable(ordersOf({ can: (action, row) => action !== ResourceAction.remove && (row?.paid ?? true) }))
    expect(await screen.findByRole("button", { name: "Actions for A-7" })).toBeTruthy()
    cleanup()
    renderTable(ordersOf({ can: removesOnlyPaid }))
    expect(await screen.findByRole("button", { name: "Actions for A-7" })).toBeTruthy()
  })

  test("stays for a table whose rows open somewhere of its own", async () => {
    render(
      <Layer>
        <ResourceTable resource={ordersOf({ readOnly: true })} onRowOpen={() => {}} />
      </Layer>,
    )
    expect(await screen.findByRole("button", { name: "Actions for A-7" })).toBeTruthy()
  })
})

describe("a column", () => {
  test("links to the related record, and link: false shows it without the link", async () => {
    renderTable(ordersOf())
    expect((await screen.findAllByRole("link", { name: "Customer: Ada" })).length).toBe(2)
    cleanup()
    renderTable(ordersOf({ link: false }))
    expect((await screen.findAllByText("Ada")).length).toBe(2)
    expect(screen.queryByRole("link", { name: "Customer: Ada" })).toBeNull()
  })

  test("a cell that answers a message shows it in the app's language", async () => {
    renderTable(ordersOf())
    expect(await screen.findByText("Paid in full")).toBeTruthy()
    expect(document.body.textContent).not.toContain("orders.paid")
  })
})

describe("the delete confirmation", () => {
  test("has a button of its own words, and the button that opens it keeps remove's", async () => {
    const user = userEvent.setup()
    render(
      <Layer path="/orders/7">
        <ResourceDetail resource={ordersOf()} id={7} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Delete order" }))
    const dialog = await screen.findByRole("alertdialog")
    expect(within(dialog).getByRole("button", { name: "Yes, delete it" })).toBeTruthy()
    expect(within(dialog).queryByRole("button", { name: "Delete order" })).toBeNull()
  })
})

describe("a hasMany in view on the record's page", () => {
  test("RowsMode.section is its table under the values, with no tab", async () => {
    const { container } = render(
      <Layer path="/orders/7">
        <ResourceDetail resource={ordersOf({ mode: RowsMode.section })} id={7} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Notes", level: 2 })).toBeTruthy()
    expect(await screen.findByRole("table", { name: "Notes" })).toBeTruthy()
    expect(await screen.findByText("Called the customer")).toBeTruthy()
    expect(screen.queryByText("Another order's")).toBeNull()
    expect(screen.queryByRole("tab")).toBeNull()
    expect(container.querySelector('[data-slot="resource-detail-aside"]')).toBeNull()
    expect(await axeViolations(container)).toEqual([])
  })

  test("RowsMode.list is a read-only list", async () => {
    render(
      <Layer path="/orders/7">
        <ResourceDetail resource={ordersOf({ mode: RowsMode.list })} id={7} />
      </Layer>,
    )
    const list = await screen.findByRole("list", { name: "Notes" })
    expect((await within(list).findAllByRole("listitem")).length).toBe(1)
    expect(within(list).queryByRole("button")).toBeNull()
  })

  test("an own record page starts from the block and changes a part of it", async () => {
    const orders = ordersOf({ mode: RowsMode.list })
    const nav = defineNav({
      items: [
        navItem(orders, {
          screens: {
            detail: ({ resource, id, row }) => (
              <ResourceDetail
                resource={resource}
                id={id}
                sections={[
                  { id: "state", title: "Payment", content: () => <p>{row.paid ? "Settled" : "Open"}</p> },
                  { id: "main", title: "Order", fields: ["customer"] },
                ]}
              />
            ),
          },
        }),
      ],
    })
    render(
      <Layer path="/orders/7">
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect(await screen.findByText("Settled")).toBeTruthy()
    await waitFor(() => expect(screen.getByRole("link", { name: "Customer: Ada" })).toBeTruthy())
    expect(await screen.findByText("Called the customer")).toBeTruthy()
  })
})
