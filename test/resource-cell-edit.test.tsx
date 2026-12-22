import { type ColumnDef, type RouterAdapter, type Session } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { backoffice, type Customer } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const agent = createAgent()

const columns: ColumnDef<Customer>[] = [
  { key: "name", editable: true },
  { key: "email", editable: true },
  { key: "status" },
]

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={session?.user} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
      <NavDialogs />
    </DataLayer>
  )
}

async function setup(options: { readOnly?: boolean } = {}) {
  const office = backoffice({ count: 3, ...options })
  const rows = await office.customerService.list(
    { filter: {}, size: 10, position: { page: 1 }, sort: [] },
    { signal: new AbortController().signal },
  )
  const first = rows.items.toSorted((a, b) => a.name.localeCompare(b.name))[0]!
  render(
    <Layer router={office.router} session={office.session}>
      <ResourceTable resource={office.customers} columns={columns} rowActions={false} />
    </Layer>,
  )
  const table = await screen.findByRole("table", { name: "Clientes" })
  await within(table).findByRole("group", { name: `Nombre, ${first.name}` })
  return { office, table, first }
}

const display = (table: HTMLElement, name: string) =>
  within(within(table).getByRole("group", { name }))
    .getAllByRole("button")
    .find((button) => button.getAttribute("aria-describedby") !== null)!

const stored = async (office: ReturnType<typeof backoffice>, id: number) =>
  office.customerService.get(id, { signal: new AbortController().signal })

function listRef() {
  const entry = agent.snapshot().find((item) => item.label === "Lista de clientes")
  if (!entry) throw new Error("No list tool on the page.")
  return entry.ref
}

async function editCell(args: unknown[]) {
  const result = await agent.act({ steps: [{ ref: listRef(), action: "editCell", args }] })
  return { ok: result.ok, error: result.error?.message }
}

describe("ResourceTable inline cell edit", () => {
  test("Enter or F2 edits, Enter saves through the update op, Escape puts the value back", async () => {
    const user = userEvent.setup()
    const { office, table, first } = await setup()
    display(table, `Nombre, ${first.name}`).focus()
    await user.keyboard("{F2}")
    const field = within(table).getByRole("textbox", { name: `Nombre, ${first.name}` })
    await user.clear(field)
    await user.type(field, "Zoe Quiroga{Escape}")
    expect((await stored(office, first.id)).name).toBe(first.name)
    display(table, `Nombre, ${first.name}`).focus()
    await user.keyboard("{Enter}")
    await user.clear(within(table).getByRole("textbox"))
    await user.type(within(table).getByRole("textbox"), "Ada Quiroga{Enter}")
    await waitFor(async () => expect((await stored(office, first.id)).name).toBe("Ada Quiroga"))
    expect(await within(table).findByRole("group", { name: "Nombre, Ada Quiroga" })).toBeTruthy()
  })

  test("Tab saves and moves to the next editable cell", async () => {
    const user = userEvent.setup()
    const { office, table, first } = await setup()
    display(table, `Nombre, ${first.name}`).focus()
    await user.keyboard("{Enter}")
    await user.clear(within(table).getByRole("textbox"))
    await user.type(within(table).getByRole("textbox"), "Ada Quiroga")
    await user.keyboard("{Tab}")
    await waitFor(async () => expect((await stored(office, first.id)).name).toBe("Ada Quiroga"))
    expect(document.activeElement?.closest("[data-resource-cell]")?.getAttribute("aria-label")).toBe(
      `Email, Ada Quiroga`,
    )
  })

  test("an empty required value keeps editing, a value the schema refuses doesn't save, and both say why", async () => {
    const user = userEvent.setup()
    const { office, table, first } = await setup()
    display(table, `Nombre, ${first.name}`).focus()
    await user.keyboard("{Enter}")
    await user.clear(within(table).getByRole("textbox"))
    await user.keyboard("{Enter}")
    expect(within(table).getByRole("textbox")).toBeTruthy()
    expect(await screen.findByText("Este campo es obligatorio.")).toBeTruthy()
    await user.keyboard("{Escape}")
    display(table, `Email, ${first.name}`).focus()
    await user.keyboard("{Enter}")
    await user.clear(within(table).getByRole("textbox"))
    await user.type(within(table).getByRole("textbox"), "not-an-email{Enter}")
    expect(await screen.findByText("Introduce un correo electrónico válido.")).toBeTruthy()
    expect((await stored(office, first.id)).email).toBe(first.email)
  })

  test("the save shows at once and goes back when the service refuses it", async () => {
    const user = userEvent.setup()
    const { office, table, first } = await setup()
    const { promise, reject } = Promise.withResolvers<Customer>()
    const update = vi.spyOn(office.customerService, "update").mockImplementation(() => promise)
    display(table, `Nombre, ${first.name}`).focus()
    await user.keyboard("{Enter}")
    await user.clear(within(table).getByRole("textbox"))
    await user.type(within(table).getByRole("textbox"), "Ada Quiroga{Enter}")
    expect(await within(table).findByText("Ada Quiroga")).toBeTruthy()
    await waitFor(() => expect(update).toHaveBeenCalled())
    reject(new Error("boom"))
    expect(await within(table).findByRole("group", { name: `Nombre, ${first.name}` })).toBeTruthy()
    expect(within(table).queryByText("Ada Quiroga")).toBeNull()
    expect(await screen.findByText(/Algo ha fallado|El servidor/u)).toBeTruthy()
  })

  test("a session that can't update gets each cell disabled with the reason", async () => {
    const { table, first } = await setup({ readOnly: true })
    const button = display(table, `Nombre, ${first.name}`)
    expect(button.getAttribute("aria-disabled")).toBe("true")
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Solo lectura.")
  })

  test("agents edit a cell with editCell, refused with why", async () => {
    const { office, first } = await setup()
    const id = String(first.id)
    expect((await editCell([id, "name", "Ada Quiroga"])).ok).toBe(true)
    await waitFor(async () => expect((await stored(office, first.id)).name).toBe("Ada Quiroga"))
    const invalid = await editCell([id, "email", "nope"])
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toContain("editCell isn't valid: Introduce un correo electrónico válido.")
    const status = await editCell([id, "status", "blocked"])
    expect(status.error).toContain(`editCell no está disponible: no hay ninguna columna editable «status».`)
    const missing = await editCell(["999", "name", "x"])
    expect(missing.error).toContain("editCell no está disponible: no hay ningún registro aquí con el id «999».")
    expect((await stored(office, first.id)).email).toBe(first.email)
  })

  test("agents can't edit a cell the session can't update", async () => {
    const { first } = await setup({ readOnly: true })
    const refused = await editCell([String(first.id), "name", "Ada"])
    expect(refused.ok).toBe(false)
    expect(refused.error).toMatch(/Solo lectura/u)
  })
})
