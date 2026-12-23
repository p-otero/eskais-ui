import {
  defineResource,
  FormStage,
  httpServiceError,
  LinesLayout,
  memoryRouter,
  memoryService,
  quantityTimes,
  ServiceFailure,
  type ResourceService,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, lines as linesField, number as numberField, relation, text } from "@/components/ui/fields"
import { Form } from "@/components/ui/form"
import { NativeSelect } from "@/components/ui/native-select"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceLines } from "@/components/ui/resource-lines"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/purchase-orders/new")} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry
}

const product = z.object({ id: z.number(), name: z.string() })
const line = z.object({
  productId: z.number(),
  quantity: z.number().int().min(1),
  unitCost: z.number().min(0),
})
const purchaseOrder = z.object({
  id: z.number(),
  supplier: z.string().min(1),
  lines: z.array(line),
})
type PurchaseOrder = z.infer<typeof purchaseOrder>
type PurchaseOrderInput = Omit<PurchaseOrder, "id">

function shop() {
  const products = defineResource("line-products", {
    one: "Producto",
    other: "Productos",
    service: memoryService(product, {
      rows: [
        { id: 1, name: "Tuerca" },
        { id: 2, name: "Caja" },
      ],
    }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre" }),
    },
  })
  const memory = memoryService(purchaseOrder, { rows: [] })
  const bodies: PurchaseOrderInput[] = []
  const service: ResourceService<PurchaseOrder, number, Record<string, unknown>, PurchaseOrderInput> = {
    ...memory,
    async create(input, context) {
      bodies.push(input)
      const errors = input.lines.flatMap((entry, index) =>
        entry.quantity > 100 ? [{ property: `lines[${String(index)}].quantity`, message: "No hay tantas." }] : [],
      )
      if (errors.length > 0) throw new ServiceFailure(httpServiceError(400, { errors }))
      return memory.create(input, context)
    },
  }
  const orders = defineResource("line-orders", {
    one: "Pedido",
    other: "Pedidos",
    service,
    title: (row) => row.supplier,
    fields: {
      id: data(z.number()),
      supplier: text({ label: "Proveedor", required: true }),
      lines: linesField(
        {
          productId: relation(() => products, { label: "Producto", required: true, show: "name" }),
          quantity: numberField({ label: "Cantidad", required: true, integer: true, min: 1 }),
          unitCost: numberField({ label: "Coste", required: true, min: 0 }),
        },
        {
          label: "Líneas",
          column: false,
          total: { amount: quantityTimes("unitCost"), currency: "EUR" },
        },
      ),
    },
  })
  return { orders, bodies, memory }
}

const defaults: Partial<PurchaseOrderInput> = {
  supplier: "Greenhill",
  lines: [
    { productId: 1, quantity: 2, unitCost: 1.5 },
    { productId: 2, quantity: 300, unitCost: 0.3 },
  ],
}

describe("ResourceLines", () => {
  test("moves lines from the keyboard, keeps the focus on the moved line, and totals them", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { orders } = shop()
    render(
      <Layer>
        <ResourceForm resource={orders} defaults={defaults} draft={false} />
      </Layer>,
    )
    const lines = await screen.findByRole("group", { name: "Líneas" })
    expect(within(lines).getByText(/93,00\s€/u)).toBeTruthy()
    expect(within(lines).getByRole("button", { name: "Subir la línea 1" }).hasAttribute("disabled")).toBe(true)
    within(lines).getByRole("button", { name: "Bajar la línea 1" }).focus()
    await user.keyboard("{Enter}")
    expect((within(lines).getByRole("textbox", { name: /^Cantidad 1\b/u }) as HTMLInputElement).value).toBe("300")
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Subir la línea 2")
    expect(within(lines).getByText("Línea 1 movida a la posición 2.")).toBeTruthy()
    await user.click(within(lines).getByRole("button", { name: "Quitar la línea 2" }))
    expect(within(lines).getByText(/90,00\s€/u)).toBeTruthy()
    await user.click(within(lines).getByRole("button", { name: "Añadir línea" }))
    expect(within(lines).getByRole("textbox", { name: /^Cantidad 2\b/u })).toBeTruthy()
  })

  test("a narrow screen draws each line as a group of labelled fields, with the total under them", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("47.5rem"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    const { orders } = shop()
    render(
      <Layer>
        <ResourceForm resource={orders} defaults={defaults} draft={false} />
      </Layer>,
    )
    const lines = await screen.findByRole("group", { name: "Líneas" })
    expect(within(lines).queryByRole("table")).toBeNull()
    expect(within(lines).getByRole("group", { name: "Línea 2" })).toBeTruthy()
    expect(within(lines).getByText(/93,00\s€/u)).toBeTruthy()
    vi.unstubAllGlobals()
  })

  test("the server's error on a line shows on its cell, and the body keeps the lines nested", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const { orders, bodies, memory } = shop()
    render(
      <Layer>
        <ResourceForm resource={orders} defaults={defaults} draft={false} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo pedido" })
    await user.click(within(form).getByRole("button", { name: "Crear pedido" }))
    const lines = within(form).getByRole("group", { name: "Líneas" })
    expect(await within(lines).findByText("No hay tantas.")).toBeTruthy()
    expect(
      within(lines)
        .getByRole("textbox", { name: /^Cantidad 2\b/u })
        .getAttribute("aria-invalid"),
    ).toBe("true")
    expect(bodies[0]).toEqual(defaults)
    const quantity = within(lines).getByRole("textbox", { name: /^Cantidad 2\b/u })
    await user.clear(quantity)
    await user.type(quantity, "30")
    await user.click(within(form).getByRole("button", { name: "Crear pedido" }))
    await waitFor(() => expect(memory.rows()).toHaveLength(1))
    expect(memory.rows()[0]?.lines.map((entry) => entry.quantity)).toEqual([2, 30])
  })

  test("agents add, remove and move lines by number, and get why when they can't", async () => {
    const { orders } = shop()
    render(
      <Layer>
        <ResourceForm resource={orders} defaults={defaults} draft={false} />
      </Layer>,
    )
    const lines = await screen.findByRole("group", { name: "Líneas" })
    const { ref } = refOf("resource-lines")
    const first = await agent.act({ steps: [{ ref, action: "moveUp", args: ["1"] }] })
    expect(first.ok).toBe(false)
    expect(parseActionRefusal(first.error)).toMatchObject({ action: "moveUp", kind: "unavailable" })
    expect(first.error?.message).toContain("la línea 1 ya es la primera")
    const missing = await agent.act({ steps: [{ ref, action: "remove", args: [9] }] })
    expect(missing.error?.message).toContain("no hay línea 9")
    const added = await agent.act({ steps: [{ ref, action: "add", args: [{ quantity: 5, unitCost: 2, price: 99 }] }] })
    expect(added.ok).toBe(true)
    await waitFor(() =>
      expect((within(lines).getByRole("textbox", { name: /^Cantidad 3\b/u }) as HTMLInputElement).value).toBe("5"),
    )
    const moved = await agent.act({ steps: [{ ref, action: "moveDown", args: [1] }] })
    expect(moved.ok).toBe(true)
    await waitFor(() =>
      expect((within(lines).getByRole("textbox", { name: /^Cantidad 1\b/u }) as HTMLInputElement).value).toBe("300"),
    )
    const last = await agent.act({ steps: [{ ref, action: "moveDown", args: ["3"] }] })
    expect(last.error?.message).toContain("la línea 3 ya es la última")
    const removed = await agent.act({ steps: [{ ref, action: "remove", args: ["3"] }] })
    expect(removed.ok).toBe(true)
    await waitFor(() => expect(within(lines).queryByRole("textbox", { name: /^Cantidad 3\b/u })).toBeNull())
    expect(refOf("resource-lines").items?.map((item) => item.label)).toEqual([
      "Línea 1: Producto: 2, Cantidad: 300, Coste: 0.3",
      "Línea 2: Producto: 1, Cantidad: 2, Coste: 1.5",
    ])
  })
})

function EnglishLayer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/orders/new")} locale="en-US">
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

const orderLine = z.object({
  productId: z.number(),
  quantity: z.number().int().min(1),
  unitCost: z.number().min(0),
})
const newOrder = z.object({ id: z.number(), lines: z.array(orderLine) })

describe("ResourceLines as one group per line", () => {
  test("each line is a group named Line n with plain field labels; Add focuses the new line, Remove gives it back to Add", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const orders = defineResource("grouped-orders", {
      one: "Order",
      other: "Orders",
      service: memoryService(newOrder, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        lines: linesField(
          {
            productId: numberField({ label: "Product", required: true }),
            quantity: numberField({ label: "Quantity", required: true, integer: true, min: 1 }),
            unitCost: numberField({ label: "Unit cost", required: true, min: 0 }),
          },
          {
            label: "Lines",
            column: false,
            total: { amount: quantityTimes("unitCost"), currency: "USD" },
            layout: LinesLayout.groups,
          },
        ),
      },
    })
    render(
      <EnglishLayer>
        <ResourceForm
          resource={orders}
          defaults={{ lines: [{ productId: 1, quantity: 2, unitCost: 1.5 }] }}
          draft={false}
        />
      </EnglishLayer>,
    )
    const lines = await screen.findByRole("group", { name: "Lines" })
    const first = within(lines).getByRole("group", { name: "Line 1" })
    expect(within(first).getByRole("textbox", { name: "Quantity" })).toBeTruthy()
    expect(within(lines).getByText("$3.00")).toBeTruthy()
    await user.click(within(lines).getByRole("button", { name: "Add line" }))
    const second = within(lines).getByRole("group", { name: "Line 2" })
    expect(second.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.closest("[data-slot=field]")?.textContent).toContain("Product")
    await user.click(within(second).getByRole("button", { name: "Remove line 2" }))
    expect(within(lines).queryByRole("group", { name: "Line 2" })).toBeNull()
    expect(document.activeElement?.textContent).toBe("Add line")
  })

  test("a form's own words and a cell's own control: a native select that reads Name (SKU)", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const orders = defineResource("worded-orders", {
      one: "Order",
      other: "Orders",
      service: memoryService(newOrder, { rows: [] }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        lines: linesField({
          productId: numberField({ label: "Product", required: true }),
          quantity: numberField({ label: "Quantity", required: true }),
        }),
      },
    })
    const columns = orders.formFields(FormStage.create)[0]?.fields ?? []
    const choices = [
      { value: "1", label: "Wing nut M6 (WN-M6)" },
      { value: "2", label: "Washer M6 (WS-M6)" },
    ]
    render(
      <EnglishLayer>
        <Form
          schema={z.object({ lines: z.array(z.object({ productId: z.string(), quantity: z.number() })) })}
          defaultValues={{ lines: [] }}
          onSubmit={() => {}}
          label="New purchase order"
        >
          <ResourceLines
            name="lines"
            label="Lines"
            fields={columns}
            layout={LinesLayout.groups}
            labels={{ add: "Add another line" }}
            control={(column) =>
              column.key === "productId" ? <NativeSelect options={choices} placeholder="Choose" /> : undefined
            }
          />
        </Form>
      </EnglishLayer>,
    )
    await user.click(screen.getByRole("button", { name: "Add another line" }))
    const firstLine = screen.getByRole("group", { name: "Line 1" })
    const productSelect = within(firstLine).getByRole("combobox", { name: "Product" })
    expect(productSelect.tagName).toBe("SELECT")
    expect(document.activeElement).toBe(productSelect)
    expect(within(firstLine).getByRole("option", { name: "Wing nut M6 (WN-M6)" })).toBeTruthy()
  })
})
