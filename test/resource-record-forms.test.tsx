import {
  defineResource,
  memoryRouter,
  memoryService,
  MoneyUnits,
  type CanContext,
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

import { data, date, flag, lines, money, number as numberField, text as textField } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const line = z.object({ product: z.string(), quantity: z.number(), price: z.number(), shipped: z.iso.date() })
const invoice = z.object({
  id: z.number(),
  number: z.string(),
  paid: z.boolean(),
  discount: z.boolean(),
  code: z.string(),
  note: z.string(),
  lines: z.array(line),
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

const Permission = { invoicesWrite: "invoices.write" } as const
const editor = { id: "ana", role: "admin", permissions: [Permission.invoicesWrite] }
const clerk = { id: "leo", role: "clerk", permissions: [Permission.invoicesWrite] }
const viewer = { id: "eva", role: "viewer" }

const writes = ({ has }: CanContext) => has(Permission.invoicesWrite) || { allowed: false, reason: "Solo lectura." }

const isAdmin = (session: Session | undefined) =>
  typeof session?.user === "object" && session.user !== null && "role" in session.user && session.user.role === "admin"

function invoices({ editable = false, few = false }: { editable?: boolean; few?: boolean } = {}) {
  return defineResource("record-forms", {
    one: "Factura",
    other: "Facturas",
    service: memoryService(invoice, { rows: structuredClone(rows) }),
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: textField({ label: "Número" }),
      paid: data(z.boolean()),
      discount: flag({ label: "Descuento", column: false }),
      code: textField({
        label: "Código",
        column: false,
        validate: (value) => (value === "" ? "Falta el código" : undefined),
      }),
      note: textField({ label: "Nota interna" }),
      lines: lines(
        {
          product: textField({ label: "Producto" }),
          quantity: numberField({ label: "Cantidad", required: true, column: !few }),
          price: money({ label: "Precio", required: true, units: MoneyUnits.major, currency: few ? "USD" : "EUR" }),
          shipped: date({ label: "Enviado", column: !few }),
        },
        { label: "Líneas", column: false },
      ),
    },
    hidden: {
      code: (values) => values.discount !== true,
      note: (_values, { row, session }) => row?.paid === true && !isAdmin(session),
    },
    locked: { number: (_values, { row, session }) => row !== undefined && !isAdmin(session) },
    can: {
      update: writes,
      remove: writes,
    },
    detail: { editable },
  })
}

function Layer({ children, user, router }: { children: ReactNode; user?: unknown; router?: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router ?? memoryRouter("/")} user={user} locale={spanish}>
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
      <Layer user={editor}>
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
      <Layer user={clerk}>
        <ResourceForm resource={invoices()} id={1} draft={false} />
      </Layer>,
    )
    const number = await screen.findByRole("textbox", { name: "Número" })
    expect(number.hasAttribute("readonly")).toBe(true)
    expect(screen.queryByRole("textbox", { name: "Nota interna" })).toBeNull()
  })

  test("a create has no record: readOnly and hidden are asked with `row` undefined", async () => {
    render(
      <Layer user={clerk}>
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
      <Layer user={editor}>
        <ResourceForm resource={invoices()} id={2} draft={false} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: "Número" })
    await user.click(screen.getByRole("switch", { name: "Descuento" }))
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    expect(await screen.findByText("Falta el código")).toBeTruthy()
    await user.click(screen.getByRole("switch", { name: "Descuento" }))
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => {
      expect(screen.queryByText("Falta el código")).toBeNull()
    })
  })

  test("the read-only view leaves out a field hidden for the record and the session", async () => {
    render(
      <Layer user={viewer}>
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
      <Layer user={editor}>
        <ResourceDetail resource={resource} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Número" })).toBeTruthy()
    expect(container.querySelector('[data-slot="resource-detail-form"] form')).toBeTruthy()
    expect(screen.getByRole("button", { name: "Eliminar" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull()
    expect(container.querySelectorAll('[data-slot="resource-embedded"]')).toHaveLength(0)
  })

  test("a session that can't update sees the record's values, and Edit off with why", async () => {
    const { container } = render(
      <Layer user={viewer}>
        <ResourceDetail resource={invoices({ editable: true })} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("Revisada")).toBeTruthy()
    expect(container.querySelector("form")).toBeNull()
    expect(screen.getByRole("button", { name: "Editar" }).getAttribute("aria-disabled")).toBe("true")
    expect(
      screen
        .getAllByText("Solo lectura.")
        .every((text) => text.getAttribute("role") === "tooltip" || text.dataset.slot === "button-reason"),
    ).toBe(true)
  })

  test("`editable` on ResourceDetail overrides the resource", async () => {
    render(
      <Layer user={editor}>
        <ResourceDetail resource={invoices()} id={1} editable />
      </Layer>,
    )
    expect(await screen.findByRole("textbox", { name: "Número" })).toBeTruthy()
    cleanup()
    const { container } = render(
      <Layer user={editor}>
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
      <Layer user={editor}>
        <ResourceDetail resource={resource} id={2} />
      </Layer>,
    )
    const note = await screen.findByRole("textbox", { name: "Nota interna" })
    await user.type(note, "Llamar")
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(async () => {
      expect((await resource.service.get(2, { signal: new AbortController().signal })).note).toBe("Llamar")
    })
    expect(screen.getByRole("textbox", { name: "Nota interna" })).toBeTruthy()
  })
})

describe("embedded lines on the record page", () => {
  test("format money, numbers and dates as a table's columns do", async () => {
    const { container } = render(
      <Layer user={viewer}>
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

  test("a line's field with `column: false` stays out of the table, and its currency is its own", async () => {
    render(
      <Layer user={viewer}>
        <ResourceDetail resource={invoices({ few: true })} id={1} />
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
