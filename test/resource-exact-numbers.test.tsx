import {
  ChoiceControl,
  defineResource,
  defineValues,
  hasMany,
  Hidden,
  memoryRouter,
  memoryService,
  MoneyUnits,
  quantityTimes,
  RowsMode,
  textField as bareText,
  withUi,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"
import { choice, data, group, lines, money, number, text as textField } from "@/components/ui/fields"
import { lazyControl } from "@/components/ui/field-parts"

const agent = createAgent()

afterEach(() => {
  cleanup()
  document.documentElement.removeAttribute("lang")
})

function Layer({ children, locale }: { children: ReactNode; locale: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")} locale={locale}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
      <NavDialogs />
    </DataLayer>
  )
}

const part = z.object({
  id: z.number(),
  name: z.string(),
  weight: z.number().min(0),
  unitCost: z.number().min(0.01).max(99.95).multipleOf(0.01),
  stock: z.int(),
  pack: z.int().min(0).multipleOf(6),
})
function partsForm(locale = "en-US") {
  document.documentElement.lang = locale
  const service = memoryService(part, { rows: [] })
  const parts = defineResource("exact-parts", {
    one: "Part",
    other: "Parts",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: textField({ label: "Name", column: false }),
      weight: number({ label: "Weight", required: true, min: 0, column: false }),
      unitCost: money({
        label: "Unit cost",
        required: true,
        units: MoneyUnits.major,
        currency: "EUR",
        min: 0.01,
        max: 99.95,
        schema: z.number().multipleOf(0.01),
      }),
      stock: number({ label: "Stock", required: true, integer: true, column: false }),
      pack: number({ label: "Pack", required: true, integer: true, min: 0, step: 6, column: false }),
    },
  })
  render(
    <Layer locale={locale}>
      <ResourceForm
        resource={parts}
        defaults={{ name: "Bolt", weight: 1, unitCost: 1, stock: 1, pack: 6 }}
        draft={false}
      />
    </Layer>,
  )
  return service
}

const box = (name: string | RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name })
const user = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 })

async function retype(name: string | RegExp, text: string) {
  const person = user()
  await person.clear(box(name))
  await person.type(box(name), text)
}

const save = (name: string) => user().click(screen.getByRole("button", { name }))

async function saved<Row>(service: { rows(): readonly Row[] }) {
  await waitFor(() => expect(service.rows()).toHaveLength(1))
  return service.rows()[0]
}

describe("a ResourceForm saves the number a person typed or an agent set", () => {
  test("a number and an amount with decimals", async () => {
    const service = partsForm()
    await retype("Weight", "0.15")
    await retype("Unit cost", "12.34")
    await save("Create part")
    expect(await saved(service)).toMatchObject({ weight: 0.15, unitCost: 12.34 })
  })

  test("with es-ES commas, confirmed with Enter", async () => {
    const service = partsForm("es-ES")
    await retype("Weight", "2,6")
    await user().tab()
    expect(box("Weight").value).toBe("2,6")
    await retype("Unit cost", "12,34{Enter}")
    expect(await saved(service)).toMatchObject({ weight: 2.6, unitCost: 12.34 })
  })

  test("an agent's", async () => {
    const service = partsForm()
    await waitFor(() => expect(agent.snapshot().some((entry) => entry.label === "Unit cost")).toBe(true))
    const result = await agent.act({
      steps: [
        { ref: "Weight", action: "setValue", args: [0.15] },
        { ref: "Unit cost", action: "setValue", args: [12.34] },
      ],
    })
    expect(result.ok, result.error?.message).toBe(true)
    await save("Create part")
    expect(await saved(service)).toMatchObject({ weight: 0.15, unitCost: 12.34 })
  })

  test("past a limit it stays as typed, with the error, and isn't saved", async () => {
    const service = partsForm()
    await retype("Unit cost", "0")
    await user().tab()
    expect(box(/^Unit cost/u).value).toBe("0")
    await save("Create part")
    await waitFor(() => expect(box(/^Unit cost/u).getAttribute("aria-invalid")).toBe("true"))
    expect(screen.getByText("Enter 0.01 or more.")).toBeTruthy()
    await retype(/^Unit cost/u, "120{Enter}")
    expect(await screen.findByText("Enter 99.95 or less.")).toBeTruthy()
    expect(box(/^Unit cost/u).value).toBe("120")
    expect(service.rows()).toHaveLength(0)
    await user().type(box(/^Unit cost/u), "{ArrowDown}")
    expect(Number(box(/^Unit cost/u).value)).toBeLessThanOrEqual(99.95)
  })

  test("an agent's past a limit is refused with why, and never changed to the limit", async () => {
    partsForm()
    await waitFor(() => expect(agent.snapshot().some((entry) => entry.label === "Unit cost")).toBe(true))
    const result = await agent.act({ steps: [{ ref: "Unit cost", action: "setValue", args: [0] }] })
    expect(result.error?.message).toContain("takes a number from 0.01 to 99.95, not 0")
    expect(box("Unit cost").value).toBe("1")
  })

  test("a number the schema refuses stays as typed, with the schema's error, and isn't saved", async () => {
    const service = partsForm()
    await retype("Stock", "2.6")
    await retype("Unit cost", "12.345")
    await save("Create part")
    await waitFor(() => expect(box(/^Stock/u).getAttribute("aria-invalid")).toBe("true"))
    expect(box(/^Stock/u).value).toBe("2.6")
    expect(box(/^Unit cost/u).value).toBe("12.345")
    expect(box(/^Unit cost/u).getAttribute("aria-invalid")).toBe("true")
    expect(service.rows()).toHaveLength(0)
    await retype(/^Stock/u, "7")
    await retype(/^Unit cost/u, "12.35")
    await save("Create part")
    expect(await saved(service)).toMatchObject({ stock: 7, unitCost: 12.35 })
  })

  test("the arrows move by 1, an amount too, and by the schema's multiple where it has one", async () => {
    partsForm()
    await retype("Weight", "2{ArrowUp}")
    await retype("Unit cost", "2.01{ArrowUp}")
    await retype("Stock", "7{ArrowUp}")
    await retype("Pack", "12{ArrowUp}")
    expect(["Weight", "Unit cost", "Stock", "Pack"].map((name) => box(name).value)).toEqual(["3", "3.01", "8", "18"])
  })

  test("a phone offers the decimal keypad where decimals go", () => {
    partsForm()
    expect(["Weight", "Unit cost", "Pack"].map((name) => box(name).inputMode)).toEqual([
      "decimal",
      "decimal",
      "numeric",
    ])
  })
})

const LineStatus = { open: "open", inStock: "in_stock", soldOut: "sold_out", lost: "lost" } as const

const drawn = withUi(bareText, {
  cell: undefined,
  control: lazyControl(() => Promise.resolve({ default: () => <output>Drawn by the app</output> })),
})

const line = z.object({
  id: z.number().optional(),
  status: z.enum(LineStatus),
  quantity: z.number().min(0.01),
  unitCost: z.number().min(0).multipleOf(0.01),
  taxId: z.number().optional(),
  note: z.string().optional(),
  locked: z.string().optional(),
})
const order = z.object({ id: z.number(), lines: z.array(line) })
type Order = z.infer<typeof order>

function ordersForm(defaults: Partial<Order>, locale = "en-US") {
  document.documentElement.lang = locale
  const service = memoryService(order, { rows: [] })
  const orders = defineResource("exact-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      lines: lines(
        {
          id: number({ label: "Id", form: false }),
          status: choice(
            defineValues({ open: "Open", in_stock: "Ready to ship", sold_out: "Sold out", lost: "Lost" }),
            { label: "Status", placeholder: "Pick one", required: true },
          ),
          quantity: number({ label: "Quantity", required: true, min: 0.01 }),
          unitCost: money({ label: "Unit cost", required: true, units: MoneyUnits.major, currency: "EUR", min: 0 }),
          taxId: choice(
            () =>
              Promise.resolve([
                { value: 4, label: "Reduced" },
                { value: 21, label: "Standard" },
              ]),
            { label: "Tax", control: ChoiceControl.select },
          ),
          note: drawn({ label: "Note" }),
          locked: textField({ label: "Locked" }),
        },
        {
          label: "Lines",
          column: false,
          total: { amount: quantityTimes("unitCost"), currency: "EUR" },
          locked: { locked: ({ status }) => status === LineStatus.lost },
        },
      ),
    },
  })
  render(
    <Layer locale={locale}>
      <ResourceForm resource={orders} defaults={defaults} draft={false} />
    </Layer>,
  )
  return service
}

describe("lines", () => {
  test("save the decimals typed and set by an agent, with the total of them", async () => {
    const service = ordersForm({ lines: [{ status: "open", quantity: 1, unitCost: 1 }] }, "es-ES")
    await retype(/^Quantity 1/u, "0,15")
    await retype(/^Unit cost 1/u, "12,34")
    expect(await screen.findByText(/1,85\s€/u)).toBeTruthy()
    const result = await agent.act({ steps: [{ ref: "Quantity 1", action: "setValue", args: [2.6] }] })
    expect(result.ok, result.error?.message).toBe(true)
    await save("Create order")
    expect((await saved(service))?.lines[0]).toMatchObject({ quantity: 2.6, unitCost: 12.34 })
  })

  test("a hidden child isn't shown, keeps its value, and Add line's focus goes past it", async () => {
    const service = ordersForm({ lines: [{ id: 8, status: "open", quantity: 1, unitCost: 1 }] })
    expect(screen.queryByRole("columnheader", { name: "Id" })).toBeNull()
    await user().click(screen.getByRole("button", { name: "Add line" }))
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: /^Status 2/u }))
    await user().click(screen.getByRole("button", { name: "Remove line 2" }))
    await save("Create order")
    expect((await saved(service))?.lines[0]?.id).toBe(8)
  })

  test("an enum child lists its declared labels, and choices over numbers save numbers", async () => {
    const service = ordersForm({ lines: [{ status: "open", quantity: 1, unitCost: 1 }] })
    const person = user()
    await person.click(screen.getByRole("combobox", { name: /^Status 1/u }))
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Open",
      "Ready to ship",
      "Sold out",
      "Lost",
    ])
    await person.click(screen.getByRole("option", { name: "Ready to ship" }))
    await person.click(screen.getByRole("combobox", { name: /^Tax 1/u }))
    await person.click(await screen.findByRole("option", { name: "Standard" }))
    await save("Create order")
    expect((await saved(service))?.lines[0]).toMatchObject({ status: "in_stock", taxId: 21 })
  })

  test("a child's own render, placeholder and read-only rule, asked with its line", async () => {
    ordersForm({
      lines: [
        { status: "open", quantity: 1, unitCost: 1 },
        { status: "lost", quantity: 1, unitCost: 1 },
      ],
    })
    expect(screen.getAllByText("Drawn by the app")).toHaveLength(2)
    expect(box(/^Locked 1/u).readOnly).toBe(false)
    expect(box(/^Locked 2/u).readOnly).toBe(true)
    await user().click(screen.getByRole("button", { name: "Add line" }))
    expect(screen.getByRole("combobox", { name: /^Status 3/u }).textContent).toContain("Pick one")
  })

  test("a child only for another role isn't in the form", () => {
    const customer = z.object({ id: z.number(), name: z.string() })
    const visit = z.object({
      id: z.number(),
      customerId: z.number(),
      reason: z.string(),
      diagnosis: z.string(),
    })
    defineResource("exact-visits", {
      one: "Visit",
      other: "Visits",
      service: memoryService(visit, { rows: [] }),
      title: (row) => row.reason,
      fields: {
        id: data(z.number()),
        customerId: number({ required: true }),
        reason: textField({ label: "Why" }),
        diagnosis: textField({ label: "Diagnosis", can: ({ has }) => has("visits.diagnose") || Hidden }),
      },
    })
    const customers = defineResource("exact-customers", {
      one: "Customer",
      other: "Customers",
      service: memoryService(customer, { rows: [] }),
      title: (row) => row.name,
      fields: {
        id: data(z.number()),
        name: textField({ label: "Name", readOnly: true }),
      },
      related: { visits: hasMany("exact-visits", { foreignKey: "customerId", mode: RowsMode.inline }) },
    })
    const client = new QueryClient()
    render(
      <DataLayer client={client} router={memoryRouter("/")} locale="en-US" user={{ id: "1", permissions: [] }}>
        <ResourceForm resource={customers} draft={false} />
        <NavDialogs />
      </DataLayer>,
    )
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader")
    expect(headers.map((header) => header.textContent)).toEqual(["Why", "Actions"])
  })
})

test("an embedded subdocument saves its decimals and takes what its fields declare", async () => {
  const price = z.object({
    amount: z.number().min(0),
    unit: z.enum(["kg", "piece"]),
    source: z.string().optional(),
  })
  const product = z.object({ id: z.number(), price: price })
  const service = memoryService(product, { rows: [] })
  const products = defineResource("exact-products", {
    one: "Product",
    other: "Products",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      price: group(
        {
          amount: number({ label: "Amount", description: "Without tax", required: true, min: 0 }),
          unit: choice(defineValues({ kg: "Per kilo", piece: "Piece" }), { label: "Unit", required: true }),
          source: textField({ label: "Source", form: false }),
        },
        { label: "Price", required: true, column: false },
      ),
    },
  })
  render(
    <Layer locale="en-US">
      <ResourceForm resource={products} defaults={{ price: { amount: 1, unit: "kg" } }} draft={false} />
    </Layer>,
  )
  expect(screen.getByText("Without tax")).toBeTruthy()
  expect(screen.getByText("Per kilo")).toBeTruthy()
  expect(screen.queryByText("Source")).toBeNull()
  await retype("Amount", "12.34")
  await save("Create product")
  expect(await saved(service)).toMatchObject({ price: { amount: 12.34, unit: "kg" } })
})
