import es from "@eskais/app-sdk/locales/es.json"
import {
  Align,
  ColumnKind,
  defineLocale,
  defineResource,
  defineValues,
  defineView,
  FormStage,
  memoryRouter,
  MobileSlot,
  memoryService,
  MoneyUnits,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceList } from "@/components/ui/resource-list"
import { ResourceTable } from "@/components/ui/resource-table"
import { data, text, money, number, relation, choice, group, lines } from "@/components/ui/fields"

const spanish = defineLocale("es", {
  base: es,
  messages: { resources: { "review-orders": { create: "Nueva línea" } } },
})

const STATUS = "status"

afterEach(cleanup)

const Status = { pending: "pending", paid: "paid" } as const
const product = z.object({ id: z.number(), name: z.string(), price: z.number() })
const address = z.object({ street: z.string(), city: z.string() })
const parcel = z.object({ code: z.string(), weight: z.number() })
const order = z.object({
  id: z.number(),
  number: z.string(),
  productId: z.number(),
  status: z.enum(Status),
  shipping: address,
  parcels: z.array(parcel),
})

function store() {
  const products = defineResource("review-products", {
    one: "Producto",
    other: "Productos",
    service: memoryService(product, { rows: [{ id: 1, name: "Silla", price: 89 }] }),
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Producto" }),
      price: money({ required: true, units: MoneyUnits.major, currency: "EUR", column: { align: Align.end } }),
    },
  })
  const orders = defineResource("review-orders", {
    one: "Línea",
    other: "Líneas",
    service: memoryService(order, {
      rows: Array.from({ length: 30 }, (_, index) => ({
        id: index + 1,
        number: `L-${String(index + 1)}`,
        productId: 1,
        status: index % 2 === 0 ? Status.pending : Status.paid,
        shipping: { street: "Gran Vía 1", city: "Madrid" },
        parcels: [{ code: "A1", weight: 2 }],
      })),
    }),
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Número" }),
      productId: relation(() => products, {
        label: "Producto",
        required: true,
        show: "name",
        load: true,
        column: false,
      }),
      status: choice(defineValues({ pending: "Pendiente", paid: "Pagado" }), { label: "Estado", required: true }),
      shipping: group(
        {
          street: text({ label: "Calle" }),
          city: text({ label: "Ciudad" }),
        },
        { label: "Envío", required: true, column: false },
      ),
      parcels: lines(
        {
          code: text({ label: "Código" }),
          weight: number({ label: "Peso", required: true }),
        },
        { label: "Bultos", column: false },
      ),
    },
  })
  return { orders, products }
}

function Layer({ children, router }: { children: ReactNode; router?: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router ?? memoryRouter("/")} locale={spanish}>
      {children}
    </DataLayer>
  )
}

describe("review fixes", () => {
  test("a column through a relation keeps the related field's format, and values show their labels", async () => {
    const { orders } = store()
    const price = { key: "product.price", label: "Precio", mobile: MobileSlot.meta } as const
    const columns = Object.fromEntries(
      orders.columns(["number", price, "status"]).map((column) => [column.key, column]),
    )
    expect(columns["product.price"]).toMatchObject({ kind: ColumnKind.currency, align: Align.end })
    expect(orders.formFields(FormStage.create).find((field) => field.key === STATUS)?.options).toEqual([
      { value: "pending", label: "Pendiente" },
      { value: "paid", label: "Pagado" },
    ])
    render(
      <Layer>
        <ResourceTable resource={orders} columns={["number", price, "status"]} pageSize={10} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Líneas" })
    await waitFor(() => expect(within(table).getAllByText(/89,00\s€/u).length).toBeGreaterThan(0))
    expect(within(table).getAllByText("Pendiente").length).toBeGreaterThan(0)
    expect(within(table).queryByText("pending")).toBeNull()
    expect(await screen.findByText(/Mostrando 1–10 de 30/u)).toBeTruthy()
  })

  test("the record shows an embedded subdocument as a section and an embedded list as a table", async () => {
    const { orders } = store()
    render(
      <Layer>
        <ResourceDetail resource={orders} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "L-1" })).toBeTruthy()
    expect(screen.getByText("Envío")).toBeTruthy()
    expect(screen.getByText("Gran Vía 1")).toBeTruthy()
    const parcels = screen.getByRole("group", { name: "Bultos" })
    expect(within(parcels).getByText("A1")).toBeTruthy()
  })

  test("a resource's create label names the new form, and radios show the values' labels", async () => {
    const { orders } = store()
    render(
      <Layer>
        <ResourceForm resource={orders} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nueva línea" })
    expect(within(form).getByRole("radio", { name: "Pendiente" })).toBeTruthy()
  })

  test("the card list has a views picker once there is a view to pick", async () => {
    const user = userEvent.setup({ delay: null })
    const { orders } = store()
    const { unmount } = render(
      <Layer>
        <ResourceList resource={orders} />
      </Layer>,
    )
    expect(await screen.findByText("L-1")).toBeTruthy()
    expect(screen.queryByRole("combobox", { name: "Vistas de líneas" })).toBeNull()
    unmount()
    const view = defineView(orders, {
      presets: [{ id: "pending", label: "Pendientes", state: { filter: { status: Status.pending } } }],
    })
    render(
      <Layer>
        <ResourceList resource={orders} view={view} />
      </Layer>,
    )
    const picker = await screen.findByRole("combobox", { name: "Vistas de líneas" })
    await user.click(picker)
    expect(await screen.findByRole("option", { name: "Vista predeterminada" })).toBeTruthy()
  })
})
