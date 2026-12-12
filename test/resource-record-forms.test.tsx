import {
  ColumnKind,
  createSession,
  defineResource,
  embeds,
  FieldKind,
  memoryRouter,
  memoryService,
  type RouterAdapter,
  type Session,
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
import { ToastStack } from "@/components/ui/toast"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const line = z.object({
  product: z.string().meta({ title: "Producto" }),
  quantity: z.number().meta({ title: "Cantidad" }),
  price: z.number().meta({ title: "Precio" }),
  shipped: z.string().meta({ title: "Enviado", format: "date" }),
})
const invoice = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Número" }),
  paid: z.boolean().meta({ title: "Pagada" }),
  discount: z.boolean().meta({ title: "Descuento" }),
  code: z.string().meta({ title: "Código" }),
  note: z.string().meta({ title: "Nota interna" }),
  lines: z.array(line).meta({ title: "Líneas" }),
})
type Invoice = z.infer<typeof invoice>

const rows: Invoice[] = [
  {
    id: 1,
    number: "F-1",
    paid: true,
    discount: false,
    code: "",
    note: "Revisada",
    lines: [{ product: "Silla", quantity: 2, price: 1250.5, shipped: "2026-03-04" }],
  },
  { id: 2, number: "F-2", paid: false, discount: false, code: "", note: "", lines: [] },
]

const editor = createSession({ user: { id: "ana", role: "admin" }, can: () => true })
const viewer = createSession({
  user: { id: "eva", role: "viewer" },
  can: (action) => (action === "update" || action === "remove" ? { allowed: false, reason: "Solo lectura." } : true),
})

const isAdmin = (session: Session | undefined) =>
  typeof session?.user === "object" && session.user !== null && "role" in session.user && session.user.role === "admin"

function invoices(options: { editable?: boolean; columns?: boolean } = {}) {
  return defineResource<Invoice>()({
    key: `record-forms-${String(options.editable)}-${String(options.columns)}`,
    label: { one: "Factura", other: "Facturas" },
    schema: invoice,
    service: memoryService(invoice, { rows: structuredClone(rows) }),
    title: (row) => row.number,
    relations: {
      lines: embeds(
        z.array(line),
        options.columns === true
          ? { columns: [{ key: "product" }, { key: "price", as: ColumnKind.currency, currency: "USD" }] }
          : {},
      ),
    },
    columns: [{ key: "number" }, { key: "note" }],
    fields: [
      { key: "number", readOnly: (row, { session }) => row !== undefined && !isAdmin(session) },
      { key: "discount", as: FieldKind.switch },
      {
        key: "code",
        hidden: (values) => values.discount !== true,
        validate: (value) => (value === "" ? "Falta el código" : undefined),
      },
      { key: "note", hidden: (_values, { row, session }) => row?.paid === true && !isAdmin(session) },
      { key: "lines", fields: [{ key: "price", as: FieldKind.currency }] },
    ],
    ...(options.editable === true ? { detail: { editable: true } } : {}),
  })
}

function Layer({ children, session, router }: { children: ReactNode; session?: Session; router?: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router ?? memoryRouter("/")} session={session} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

describe("a resource field's hidden and readOnly get the record and the session", () => {
  test("hidden follows the form's values as they change and reads the record and the session", async () => {
    const user = userEvent.setup()
    const resource = invoices()
    render(
      <Layer session={editor}>
        <ResourceForm resource={resource} id={1} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: "Número" })
    expect(screen.queryByRole("textbox", { name: "Código" })).toBeNull()
    expect(screen.getByRole("textbox", { name: "Nota interna" })).toBeTruthy()
    await user.click(screen.getByRole("switch", { name: "Descuento" }))
    expect(await screen.findByRole("textbox", { name: "Código" })).toBeTruthy()
    cleanup()
    render(
      <Layer session={createSession({ user: { id: "leo", role: "clerk" }, can: () => true })}>
        <ResourceForm resource={invoices()} id={1} draft={false} />
      </Layer>,
    )
    const number = await screen.findByRole("textbox", { name: "Número" })
    expect(number.hasAttribute("readonly")).toBe(true)
    expect(screen.queryByRole("textbox", { name: "Nota interna" })).toBeNull()
  })

  test("a create has no record: readOnly and hidden are asked with `row` undefined", async () => {
    render(
      <Layer session={createSession({ user: { id: "leo", role: "clerk" }, can: () => true })}>
        <ResourceForm resource={invoices()} draft={false} />
      </Layer>,
    )
    const number = await screen.findByRole("textbox", { name: "Número" })
    expect(number.hasAttribute("readonly")).toBe(false)
    expect(screen.getByRole("textbox", { name: "Nota interna" })).toBeTruthy()
  })

  test("a field hidden for the record isn't checked on submit", async () => {
    const user = userEvent.setup()
    render(
      <Layer session={editor}>
        <ResourceForm resource={invoices()} id={2} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: "Número" })
    await user.click(screen.getByRole("switch", { name: "Descuento" }))
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    expect(await screen.findByText("Falta el código")).toBeTruthy()
    await user.click(screen.getByRole("switch", { name: "Descuento" }))
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => {
      expect(screen.queryByText("Falta el código")).toBeNull()
    })
  })

  test("the read-only view leaves out a field hidden for the record and the session", async () => {
    render(
      <Layer session={viewer}>
        <ResourceForm resource={invoices()} id={1} draft={false} />
      </Layer>,
    )
    expect(await screen.findByText("Solo lectura.")).toBeTruthy()
    expect(screen.getByText("F-1")).toBeTruthy()
    expect(screen.queryByText("Nota interna")).toBeNull()
  })
})

describe("a record page that is its own edit form", () => {
  test("`detail.editable` shows the form with delete around it, and no Edit button", async () => {
    const resource = invoices({ editable: true })
    const { container } = render(
      <Layer session={editor}>
        <ResourceDetail resource={resource} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Número" })).toBeTruthy()
    expect(container.querySelector('[data-slot="resource-detail-form"] form')).toBeTruthy()
    expect(screen.getByRole("button", { name: "Eliminar" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull()
    expect(container.querySelectorAll('[data-slot="resource-embedded"]')).toHaveLength(0)
  })

  test("a session that can't update sees the record's values", async () => {
    const { container } = render(
      <Layer session={viewer}>
        <ResourceDetail resource={invoices({ editable: true })} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("Revisada")).toBeTruthy()
    expect(container.querySelector("form")).toBeNull()
    expect(screen.queryByText("Solo lectura.")).toBeNull()
  })

  test("`editable` on ResourceDetail overrides the resource", async () => {
    render(
      <Layer session={editor}>
        <ResourceDetail resource={invoices()} id={1} editable />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Número" })).toBeTruthy()
    cleanup()
    const { container } = render(
      <Layer session={editor}>
        <ResourceDetail resource={invoices({ editable: true })} id={1} editable={false} />
      </Layer>,
    )
    expect(await screen.findByRole("button", { name: "Editar" })).toBeTruthy()
    expect(container.querySelector("form")).toBeNull()
  })

  test("saving keeps the page and its record", async () => {
    const user = userEvent.setup()
    const resource = invoices({ editable: true })
    render(
      <Layer session={editor}>
        <ResourceDetail resource={resource} id={2} />
      </Layer>,
    )
    const note = await screen.findByRole("textbox", { name: "Nota interna" })
    await user.type(note, "Llamar")
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(async () => {
      expect((await resource.service.get(2, { signal: new AbortController().signal })).note).toBe("Llamar")
    })
    expect(screen.getByRole("textbox", { name: "Nota interna" })).toBeTruthy()
  })
})

describe("embedded lines on the record page", () => {
  test("format money, numbers and dates as a table's columns do", async () => {
    const { container } = render(
      <Layer session={viewer}>
        <ResourceDetail resource={invoices()} id={1} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Líneas" })
    const cells = within(table)
      .getAllByRole("cell")
      .map((cell) => cell.textContent)
    expect(cells).toEqual([
      "Silla",
      "2",
      new Intl.NumberFormat("es", { style: "currency", currency: "EUR" }).format(1250.5),
      new Intl.DateTimeFormat("es", { dateStyle: "medium", timeZone: "UTC" }).format(new Date("2026-03-04")),
    ])
    expect(container.querySelector('[data-slot="resource-embedded"]')).toBeTruthy()
  })

  test("the relation's `columns` pick, order and word them", async () => {
    render(
      <Layer session={viewer}>
        <ResourceDetail resource={invoices({ columns: true })} id={1} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Líneas" })
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Producto", "Precio"])
    expect(
      within(table)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ).toEqual(["Silla", new Intl.NumberFormat("es", { style: "currency", currency: "USD" }).format(1250.5)])
  })
})
