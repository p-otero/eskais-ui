import {
  ColumnKind,
  defineResource,
  embeds,
  FieldKind,
  hasMany,
  memoryRouter,
  memoryService,
  quantityTimes,
  RowsMode,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"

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
    </DataLayer>
  )
}

const part = z.object({
  id: z.number(),
  name: z.string().meta({ title: "Name" }),
  weight: z.number().min(0).meta({ title: "Weight" }),
  unitCost: z.number().min(0.01).max(99.95).multipleOf(0.01).meta({ title: "Unit cost" }),
  stock: z.int().meta({ title: "Stock" }),
  pack: z.int().min(0).multipleOf(6).meta({ title: "Pack" }),
})
type Part = z.infer<typeof part>

function partsForm(locale = "en-US") {
  document.documentElement.lang = locale
  const service = memoryService(part, { rows: [] })
  const parts = defineResource<Part>()({
    key: "exact-parts",
    label: { one: "Part", other: "Parts" },
    schema: part,
    service,
    columns: [{ key: "unitCost", as: ColumnKind.currency, currency: "EUR" }],
    fields: [{ key: "name" }, { key: "weight" }, { key: "unitCost" }, { key: "stock" }, { key: "pack" }],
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

const save = () => user().click(screen.getByRole("button", { name: "Save" }))

async function saved<Row>(service: { rows(): readonly Row[] }) {
  await waitFor(() => expect(service.rows()).toHaveLength(1))
  return service.rows()[0]
}

describe("a ResourceForm saves the number a person typed or an agent set", () => {
  test("a number and an amount with decimals", async () => {
    const service = partsForm()
    await retype("Weight", "0.15")
    await retype("Unit cost", "12.34")
    await save()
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
    await save()
    expect(await saved(service)).toMatchObject({ weight: 0.15, unitCost: 12.34 })
  })

  test("past the schema's maximum it goes to the maximum itself", async () => {
    const service = partsForm()
    await retype("Unit cost", "120")
    await save()
    expect(await saved(service)).toMatchObject({ unitCost: 99.95 })
  })

  test("a number the schema refuses stays as typed, with the schema's error, and isn't saved", async () => {
    const service = partsForm()
    await retype("Stock", "2.6")
    await retype("Unit cost", "12.345")
    await save()
    await waitFor(() => expect(box(/^Stock/u).getAttribute("aria-invalid")).toBe("true"))
    expect(box(/^Stock/u).value).toBe("2.6")
    expect(box(/^Unit cost/u).value).toBe("12.345")
    expect(box(/^Unit cost/u).getAttribute("aria-invalid")).toBe("true")
    expect(service.rows()).toHaveLength(0)
    await retype(/^Stock/u, "7")
    await retype(/^Unit cost/u, "12.35")
    await save()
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

const line = z.object({
  id: z.number().optional().meta({ title: "Id" }),
  status: z.enum(["open", "in_stock", "sold_out", "lost"]).meta({ title: "Status" }),
  quantity: z.number().min(0.01).meta({ title: "Quantity" }),
  unitCost: z.number().min(0).multipleOf(0.01).meta({ title: "Unit cost" }),
  taxId: z.number().optional().meta({ title: "Tax" }),
  note: z.string().optional().meta({ title: "Note" }),
  locked: z.string().optional().meta({ title: "Locked" }),
})
const order = z.object({ id: z.number(), lines: z.array(line).meta({ title: "Lines" }) })
type Order = z.infer<typeof order>

function ordersForm(defaults: Partial<Order>, locale = "en-US") {
  document.documentElement.lang = locale
  const service = memoryService(order, { rows: [] })
  const orders = defineResource<Order>()({
    key: "exact-orders",
    label: { one: "Order", other: "Orders" },
    schema: order,
    service,
    relations: { lines: embeds(z.array(line)) },
    fields: [
      {
        key: "lines",
        total: { amount: quantityTimes("unitCost"), currency: "EUR" },
        fields: [
          { key: "id", hidden: true },
          { key: "status", valueLabels: { in_stock: "Ready to ship" }, placeholder: "Pick one" },
          { key: "unitCost", as: FieldKind.currency },
          {
            key: "taxId",
            as: FieldKind.select,
            options: () =>
              Promise.resolve([
                { value: "4", label: "Reduced" },
                { value: "21", label: "Standard" },
              ]),
          },
          { key: "note", render: () => <output>Drawn by the app</output> },
          { key: "locked", readOnly: (_row, { values }) => values.status === "lost" },
        ],
      },
    ],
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
    await save()
    expect((await saved(service))?.lines[0]).toMatchObject({ quantity: 2.6, unitCost: 12.34 })
  })

  test("a hidden child isn't shown, keeps its value, and Add line's focus goes past it", async () => {
    const service = ordersForm({ lines: [{ id: 8, status: "open", quantity: 1, unitCost: 1 }] })
    expect(screen.queryByRole("columnheader", { name: "Id" })).toBeNull()
    await user().click(screen.getByRole("button", { name: "Add line" }))
    expect(document.activeElement).toBe(screen.getByRole("combobox", { name: /^Status 2/u }))
    await user().click(screen.getByRole("button", { name: "Remove line 2" }))
    await save()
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
    await save()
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
    const customer = z.object({ id: z.number(), name: z.string().meta({ title: "Name" }) })
    const visit = z.object({
      id: z.number(),
      customerId: z.number(),
      reason: z.string().meta({ title: "Reason" }),
      diagnosis: z.string().meta({ title: "Diagnosis" }),
    })
    defineResource<z.infer<typeof visit>>()({
      key: "exact-visits",
      schema: visit,
      service: memoryService(visit, { rows: [] }),
    })
    const customers = defineResource<z.infer<typeof customer>>()({
      key: "exact-customers",
      schema: customer,
      service: memoryService(customer, { rows: [] }),
      relations: { visits: hasMany("exact-visits", { foreignKey: "customerId", mode: RowsMode.inline }) },
      fields: [
        {
          key: "visits",
          fields: [
            { key: "reason", label: "Why" },
            { key: "diagnosis", requires: "visits.diagnose" },
          ],
        },
      ],
    })
    const client = new QueryClient()
    const session = { user: { id: "1" }, can: (operation: string) => operation !== "visits.diagnose" }
    render(
      <DataLayer client={client} router={memoryRouter("/")} locale="en-US" session={session}>
        <ResourceForm resource={customers} draft={false} />
      </DataLayer>,
    )
    const headers = within(screen.getByRole("table")).getAllByRole("columnheader")
    expect(headers.map((header) => header.textContent)).toEqual(["Why", "Actions"])
  })
})

test("an embedded subdocument saves its decimals and takes what its fields declare", async () => {
  const price = z.object({
    amount: z.number().min(0).meta({ title: "Amount" }),
    unit: z.enum(["kg", "piece"]).meta({ title: "Unit" }),
    source: z.string().optional().meta({ title: "Source" }),
  })
  const product = z.object({ id: z.number(), price: price.meta({ title: "Price" }) })
  const service = memoryService(product, { rows: [] })
  const products = defineResource<z.infer<typeof product>>()({
    key: "exact-products",
    schema: product,
    service,
    relations: { price: embeds(price) },
    fields: [
      {
        key: "price",
        fields: [
          { key: "amount", description: "Without tax" },
          { key: "unit", valueLabels: { kg: "Per kilo" } },
          { key: "source", hidden: true },
        ],
      },
    ],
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
  await save()
  expect(await saved(service)).toMatchObject({ price: { amount: 12.34, unit: "kg" } })
})
