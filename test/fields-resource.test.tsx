import {
  data,
  defineResource,
  defineValues,
  FormStage,
  memoryRouter,
  memoryService,
  MoneyUnits,
  TextFormat,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { choice, date, duration, flag, group, lines, money, number, relation, tags, text } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"

afterEach(cleanup)

const status = defineValues({ open: { label: "Open", tone: "info" }, paid: { label: "Paid", tone: "success" } })

const people = z.object({ id: z.number(), name: z.string() })
const customers = defineResource("customers", {
  one: "Customer",
  other: "Customers",
  service: memoryService(people, {
    rows: [
      { id: 7, name: "Acme" },
      { id: 8, name: "Globex" },
    ],
  }),
  title: (row) => row.name,
  fields: { id: data(z.number()), name: text({ label: "Name", required: true }) },
})

const row = {
  id: 1,
  name: "First",
  notes: "Two\nlines",
  customer: { id: 7, name: "Acme" },
  total: 1234,
  status: "open",
  due: "2026-12-22",
  urgent: true,
  labels: ["a"],
  length: "PT1H30M",
  lines: [{ product: "Pen", units: 2 }],
  address: { city: "Vigo" },
}

const amount = { units: MoneyUnits.minor, currency: "EUR" } as const

function ordersWith(defaults: { name?: string; notes?: string } = {}) {
  const service = memoryService(z.looseObject({ id: z.number() }), { rows: [row] })
  const update = vi.spyOn(service, "update")
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (entry) => entry.name,
    defaults,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", required: true, column: { editable: true } }),
      notes: text({ label: "Notes", format: TextFormat.multiline }),
      customer: relation(() => customers, { label: "Customer", input: "customer_id", show: "name", filter: true }),
      total: money({ label: "Total", filter: true, ...amount }),
      status: choice(status, { label: "Status", filter: true, column: { editable: true } }),
      due: date({ label: "Due", filter: true }),
      urgent: flag({ label: "Urgent" }),
      labels: tags({ label: "Labels" }),
      length: duration({ label: "Length" }),
      lines: lines(
        { product: text({ label: "Product" }), units: number({ label: "Units", integer: true }) },
        { label: "Lines", column: false },
      ),
      address: group({ city: text({ label: "City" }) }, { label: "Address", column: false }),
    },
  })
  return { orders, update }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/orders")} locale="en">
      {children}
    </DataLayer>
  )
}

test("a table draws each column with its field's cell", async () => {
  const { orders } = ordersWith()
  render(<ResourceTable resource={orders} />, { wrapper: Layer })
  const first = (await screen.findByText("€12.34")).closest("tr")!
  const cells = within(first)
  expect(cells.getByRole("link", { name: "Acme" })).toBeTruthy()
  expect(cells.getByText("Open")).toBeTruthy()
  expect(cells.getByText("Dec 22, 2026")).toBeTruthy()
  expect(cells.getByText("Yes")).toBeTruthy()
  expect(cells.getByText("1:30:00")).toBeTruthy()
})

test("a choice edits in its cell with the control its form has", async () => {
  const { orders, update } = ordersWith()
  render(<ResourceTable resource={orders} />, { wrapper: Layer })
  fireEvent.click(await screen.findByRole("button", { name: /^Status, First/u }))
  fireEvent.click(await screen.findByRole("option", { name: "Paid" }))
  await waitFor(() => {
    expect(update.mock.calls[0]?.[1]).toEqual({ status: "paid" })
  })
})

test("an edit opens with the record's values and sends what changed, a relation by its id", async () => {
  const { orders, update } = ordersWith()
  render(<ResourceForm resource={orders} id={1} draft={false} />, { wrapper: Layer })
  expect(await screen.findByLabelText("Total")).toHaveProperty("value", "12.34")
  expect(screen.getByLabelText("Notes").tagName).toBe("TEXTAREA")
  expect(screen.getByRole("textbox", { name: "Product 1" })).toHaveProperty("value", "Pen")
  expect(within(screen.getByRole("group", { name: "Address" })).getByLabelText("City")).toHaveProperty("value", "Vigo")
  expect(screen.getByRole("switch", { name: "Urgent" }).getAttribute("aria-checked")).toBe("true")

  const customer = screen.getByRole("combobox", { name: "Customer" })
  expect(customer).toHaveProperty("value", "Acme")
  fireEvent.input(customer, { target: { value: "Glo" } })
  fireEvent.click(await screen.findByRole("option", { name: "Globex" }))
  fireEvent.input(screen.getByLabelText("Total"), { target: { value: "20" } })
  fireEvent.input(screen.getByLabelText("City"), { target: { value: "Lugo" } })
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }))
  await waitFor(() => {
    expect(update.mock.calls[0]?.[1]).toEqual({ customer_id: 8, total: 2000, address: { city: "Lugo" } })
  })
})

test("a record's page shows what the list leaves out once: its lines and its group in a card each", async () => {
  const { orders } = ordersWith()
  const { container } = render(<ResourceDetail resource={orders} id={1} />, { wrapper: Layer })
  expect(await screen.findByRole("table", { name: "Lines" })).toBeTruthy()
  expect(screen.getAllByText("Pen")).toHaveLength(1)
  expect(screen.getAllByText("Vigo")).toHaveLength(1)
  expect(container.querySelectorAll("[data-slot=resource-embedded]")).toHaveLength(2)
})

test("a section that places the lines draws them there and not again", async () => {
  const { orders } = ordersWith()
  render(<ResourceDetail resource={orders} id={1} sections={[{ title: "Bought", fields: ["lines"] }]} />, {
    wrapper: Layer,
  })
  expect(await screen.findByRole("heading", { name: "Bought" })).toBeTruthy()
  expect(screen.getAllByText("Pen")).toHaveLength(1)
})

test("a create opens with the resource's defaults, under the form's own", async () => {
  const { orders } = ordersWith({ name: "Draft", notes: "None" })
  render(<ResourceForm resource={orders} draft={false} defaults={{ name: "Copy" }} />, { wrapper: Layer })
  expect(await screen.findByRole("textbox", { name: "Name" })).toHaveProperty("value", "Copy")
  expect(screen.getByLabelText("Notes")).toHaveProperty("value", "None")
})

test("pointing at New asks for the form's controls", async () => {
  const { orders } = ordersWith()
  const control = orders.formFields(FormStage.create)[0]?.ui?.control
  const load = vi.spyOn(control as { load: () => Promise<unknown> }, "load")
  render(<ResourcePage resource={orders} />, { wrapper: Layer })
  const create = await screen.findByRole("button", { name: /New order/ })
  load.mockClear()
  fireEvent.pointerEnter(create)
  expect(load).toHaveBeenCalled()
})

test("every field of a form, its children's too, has a control", () => {
  const { orders } = ordersWith()
  const all = orders.formFields(FormStage.create)
  const controls = [...all, ...all.flatMap((field) => field.fields ?? [])].map((field) => field.ui?.control)
  expect(controls).toHaveLength(14)
  expect(controls).not.toContain(undefined)
})
