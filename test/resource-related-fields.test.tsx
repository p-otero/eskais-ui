import en from "@eskais/app-sdk/locales/en.json"
import {
  defineApp,
  defineLocale,
  defineResource,
  defineValues,
  memoryRouter,
  memoryService,
  MoneyUnits,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  defineErrors,
  type ResourceService,
} from "@eskais/app-sdk"
import { defineImport } from "@eskais/app-sdk/files"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { choice, data, lines, money, number, relation, text } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceImport } from "@/components/ui/resource-import"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

afterEach(cleanup)

const agent = createAgent({ allow: () => true })
const user = () => userEvent.setup({ delay: null, pointerEventsCheck: 0 })
const box = (name: RegExp) => screen.getByRole<HTMLInputElement>("textbox", { name })
const plain = (element: Element | null | undefined) => (element?.textContent ?? "").replaceAll("\u00A0", " ")
const save = (name: string) => user().click(screen.getByRole("button", { name }))

const english = defineLocale("en", { base: en })
const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/payments")}
      app={app}
      user={{ id: "ana", name: "Ana" }}
      locale={english}
      errors={defineErrors({ retry: { attempts: 0 } })}
    >
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

const country = z.object({ id: z.number(), name: z.string() })
const invoice = z.object({ id: z.number(), number: z.string(), currency: z.string(), countryId: z.number() })
const payment = z.object({ id: z.number(), invoiceId: z.number(), amount: z.int(), note: z.string().optional() })

type Invoice = z.infer<typeof invoice>

function paymentShop() {
  const reads = { invoices: 0 }
  const fails = { next: false }
  const held = memoryService(invoice, {
    rows: [
      { id: 1, number: "F-1", currency: "EUR", countryId: 34 },
      { id: 2, number: "F-2", currency: "BHD", countryId: 973 },
    ],
  })
  const { getMany } = held
  const service: ResourceService<Invoice, number> = {
    ...held,
    getMany: async (ids, context) => {
      reads.invoices += 1
      if (fails.next) throw new ServiceFailure(serviceError(ServiceErrorKind.network, "offline"))
      return getMany!(ids, context)
    },
  }
  const countries = defineResource("related-countries", {
    one: "Country",
    other: "Countries",
    service: memoryService(country, {
      rows: [
        { id: 34, name: "Spain" },
        { id: 973, name: "Bahrain" },
      ],
    }),
    title: (row) => row.name,
    fields: { id: data(z.number()), name: text({ label: "Name" }) },
  })
  const invoices = defineResource("related-invoices", {
    one: "Invoice",
    other: "Invoices",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number" }),
      currency: data(z.string()),
      countryId: relation(() => countries, { label: "Country", show: "name", load: true }),
    },
  })
  const memory = memoryService(payment, {
    rows: [
      { id: 1, invoiceId: 1, amount: 1234 },
      { id: 2, invoiceId: 2, amount: 12_345 },
    ],
  })
  const payments = defineResource("payments", {
    one: "Payment",
    other: "Payments",
    service: memory,
    title: (row) => `P-${String(row.id)}`,
    fields: {
      id: data(z.number()),
      invoiceId: relation(() => invoices, {
        label: "Invoice",
        required: true,
        show: "number",
        load: true,
        columns: ["country.name"],
      }),
      amount: money({ label: "Amount", required: true, currencyField: "invoice.currency" }),
    },
  })
  const rowOf = (id: number) => memory.rows().find((row) => row.id === id)
  return { payments, memory, reads, fails, rowOf }
}

async function chooseInvoice(name: string) {
  const person = user()
  await person.click(screen.getByRole("combobox", { name: /^Invoice/u }))
  await person.click(await screen.findByRole("option", { name }))
}

describe("an amount in the currency of a related record", () => {
  test("a table shows it, and a column that goes through the relation, with one read of the related records", async () => {
    const { payments, reads } = paymentShop()
    render(
      <Layer>
        <ResourceTable resource={payments} />
      </Layer>,
    )
    const cell = await screen.findByText("F-2")
    const row = cell.closest("tr")
    await waitFor(() => expect(plain(row)).toContain("Bahrain"))
    expect(plain(row)).toContain("BHD 12.345")
    expect(plain(screen.getByText("F-1").closest("tr"))).toContain("€12.34")
    expect(screen.getByRole("columnheader", { name: /Invoice · Country · Name/u })).toBeTruthy()
    expect(reads.invoices).toBe(1)
  })

  test("the record's page shows it", async () => {
    const { payments } = paymentShop()
    render(
      <Layer>
        <ResourceDetail resource={payments} id={2} />
      </Layer>,
    )
    await waitFor(() => expect(plain(document.body)).toContain("BHD 12.345"))
  })

  test("a create stores it in the chosen record's units, and keeps what was typed when another is chosen", async () => {
    const { payments, memory } = paymentShop()
    render(
      <Layer>
        <ResourceForm resource={payments} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Amount/u })
    await chooseInvoice("F-1")
    await user().type(box(/^Amount/u), "12.3")
    await chooseInvoice("F-2")
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Create payment" }).hasAttribute("disabled")).toBe(false),
    )
    expect(box(/^Amount/u).value).toBe("12.3")
    await save("Create payment")
    await waitFor(() => expect(memory.rows().at(-1)).toMatchObject({ invoiceId: 2, amount: 12_300 }))
  })

  test("an edit opens with the amount in its currency, and refuses a decimal too many for it", async () => {
    const { payments, rowOf } = paymentShop()
    render(
      <Layer>
        <ResourceForm resource={payments} id={2} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Amount/u })
    expect(box(/^Amount/u).value).toBe("12.345")
    await user().clear(box(/^Amount/u))
    await user().type(box(/^Amount/u), "1.0005")
    await save("Save changes")
    expect(await screen.findByText("Use at most 3 decimals.")).toBeTruthy()
    await user().clear(box(/^Amount/u))
    await user().type(box(/^Amount/u), "1.005")
    await save("Save changes")
    await waitFor(() => expect(rowOf(2)?.amount).toBe(1005))
  })

  test("nothing is saved while the related record can't be read, and Try again reads it", async () => {
    const { payments, memory, fails } = paymentShop()
    render(
      <Layer>
        <ResourceForm resource={payments} defaults={{ amount: 1000 }} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /^Amount/u })
    fails.next = true
    await chooseInvoice("F-2")
    const retry = await screen.findByRole("button", { name: "Try again" })
    await save("Create payment")
    expect(memory.rows()).toHaveLength(2)
    fails.next = false
    await user().click(retry)
    expect(await screen.findByText("BHD")).toBeTruthy()
    expect(box(/^Amount/u).value).toBe("10")
    await save("Create payment")
    await waitFor(() => expect(memory.rows().at(-1)).toMatchObject({ invoiceId: 2, amount: 10_000 }))
  })

  test("agents create and update in it", async () => {
    const { payments, memory, rowOf } = paymentShop()
    render(
      <Layer>
        <ResourceTable resource={payments} />
      </Layer>,
    )
    await screen.findByText("F-2")
    const records = agent.snapshot().find((entry) => entry.label === "Payments records")!
    await agent.act({
      steps: [{ ref: records.ref, action: "create", args: [{ values: { invoiceId: 2, amount: 0.025 } }] }],
    })
    await waitFor(() => expect(memory.rows().at(-1)).toMatchObject({ invoiceId: 2, amount: 25 }))
    await agent.act({ steps: [{ ref: records.ref, action: "update", args: [{ id: 2, values: { amount: 2.5 } }] }] })
    await waitFor(() => expect(rowOf(2)?.amount).toBe(2500))
    await agent.act({
      steps: [{ ref: records.ref, action: "update", args: [{ id: 1, values: { invoiceId: 2, amount: 2.5 } }] }],
    })
    await waitFor(() => expect(rowOf(1)).toMatchObject({ invoiceId: 2, amount: 2500 }))
  })

  test("an import reads each row's from the record it names", async () => {
    const { payments, memory } = paymentShop()
    const person = user()
    render(
      <Layer>
        <ResourceImport importer={defineImport(payments, { fields: ["invoiceId", "amount"] })} />
      </Layer>,
    )
    await person.click(await screen.findByRole("button", { name: "Import file" }))
    const dialog = await screen.findByRole("dialog")
    const csv = ["Invoice,Amount", "1,0.29", "2,1.005", "1,1.005"].join("\n")
    await person.upload(
      dialog.querySelector<HTMLInputElement>('input[type="file"]')!,
      new File([csv], "payments.csv", { type: "text/csv" }),
    )
    await person.click(await within(dialog).findByRole("button", { name: "Next" }))
    const table = await within(dialog).findByRole("table")
    expect(plain(table)).toContain("€0.29")
    expect(plain(table)).toContain("BHD 1.005")
    expect(plain(table)).toContain("amount: Use at most 2 decimals.")
    await person.click(within(dialog).getByRole("button", { name: "Import 2 rows" }))
    await waitFor(() => expect(memory.rows().slice(2)).toMatchObject([{ amount: 29 }, { amount: 1005 }]))
  })
})

const orderLine = z.object({
  product: z.string(),
  price: z.int(),
  discount: z.number().nullish(),
  reason: z.string().nullish(),
})
const order = z.object({
  id: z.number(),
  status: z.enum(["open", "paid"]),
  currency: z.enum(["EUR", "BHD"]),
  lines: z.array(orderLine),
})

function orderShop(rows: z.infer<typeof orderLine>[]) {
  const service = memoryService(order, { rows: [{ id: 1, status: "open", currency: "BHD", lines: rows }] })
  const orders = defineResource("ruled-orders", {
    one: "Order",
    other: "Orders",
    service,
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      status: choice(defineValues({ open: "Open", paid: "Paid" }), { label: "Status", required: true }),
      currency: data(z.enum(["EUR", "BHD"])),
      lines: lines(
        {
          product: text({ label: "Product", required: true }),
          price: money({ label: "Price", required: true, currencyField: "currency" }),
          discount: number({ label: "Discount" }),
          reason: text({ label: "Reason" }),
        },
        {
          label: "Lines",
          column: false,
          hidden: { reason: (line) => !line.discount },
          locked: { price: (_line, { record }) => record.status === "paid" },
        },
      ),
    },
  })
  render(
    <Layer>
      <ResourceForm resource={orders} id={1} draft={false} />
    </Layer>,
  )
  return service
}

describe("the rules of a line's fields", () => {
  test("one is hidden or read-only by its own line and by the form it's in, as they change", async () => {
    orderShop([
      { product: "Bolt", price: 2500, discount: 5, reason: "Loyal" },
      { product: "Nut", price: 100 },
    ])
    await screen.findByRole("textbox", { name: /^Product 1/u })
    expect(box(/^Price 1/u).value).toBe("2.5")
    expect(box(/^Reason 1/u).value).toBe("Loyal")
    expect(screen.queryByRole("textbox", { name: /^Reason 2/u })).toBeNull()
    await user().type(box(/^Discount 2/u), "3")
    await user().tab()
    expect(await screen.findByRole("textbox", { name: /^Reason 2/u })).toBeTruthy()
    expect(box(/^Price 1/u).readOnly).toBe(false)
    await user().click(screen.getByRole("radio", { name: "Paid" }))
    await waitFor(() => expect(box(/^Price 1/u).readOnly).toBe(true))
    expect(box(/^Price 2/u).readOnly).toBe(true)
    expect(box(/^Discount 1/u).readOnly).toBe(false)
  })

  test("a column every line hides isn't there, and an agent's line leaves out what it hides", async () => {
    const service = orderShop([{ product: "Nut", price: 100 }])
    await screen.findByRole("textbox", { name: /^Product 1/u })
    expect(screen.queryByRole("columnheader", { name: "Reason" })).toBeNull()
    const entry = agent.snapshot().find((item) => item.label === "Lines" && item.actions.includes("add"))!
    const result = await agent.act({
      steps: [
        { ref: entry.ref, action: "add", args: [{ product: "Cap", price: 0.025, reason: "None" }] },
        { ref: entry.ref, action: "add", args: [{ product: "Pin", price: 1.5, discount: 2, reason: "Old" }] },
      ],
    })
    expect(result.error?.message).toBeUndefined()
    expect(screen.queryByRole("textbox", { name: /^Reason 2/u })).toBeNull()
    expect(box(/^Reason 3/u).value).toBe("Old")
    await save("Save changes")
    await waitFor(() => expect(service.rows()[0]?.lines).toHaveLength(3))
    expect(service.rows()[0]?.lines[1]).toMatchObject({ product: "Cap", price: 25 })
    expect(service.rows()[0]?.lines[1]?.reason ?? "").toBe("")
    expect(service.rows()[0]?.lines[2]).toMatchObject({ price: 1500, discount: 2, reason: "Old" })
  })
})
