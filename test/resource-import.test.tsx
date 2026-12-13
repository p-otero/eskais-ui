import { defineImport, memoryRouter, type Session } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { ResourcePage } from "@/components/ui/resource-page"
import { parseActionRefusal } from "@/lib/action-refusal"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()
let approve = false
const confirming = createAgent({ allow: (step) => !step.confirm || approve })

afterEach(cleanup)

function Layer({ children, session }: { children: ReactNode; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/customers")} session={session} locale={spanish}>
      {children}
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

const csv = [
  "Nombre,E-mail,País,Estado",
  "Atlas S.L.,hola@atlas.test,34,active",
  "Bravo,no-es-email,33,active",
  "Cielo,cielo@cielo.test,33,blocked",
  "Duna,duna@duna.test,351,active",
].join("\n")

describe("ResourceImport", () => {
  test("pairs the columns, previews the errors and creates the valid rows", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 2 })
    const importer = defineImport(office.customers, { match: { "E-mail": "email", País: "countryId" } })
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar clientes" })
    expect(within(dialog).getByText(/Nombre\*, Email\*/u)).toBeTruthy()
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File([csv], "clientes.csv", { type: "text/csv" }))
    const email = await within(dialog).findByRole("combobox", { name: "Campo para E-mail" })
    expect(email.textContent).toContain("Email")
    await user.click(within(dialog).getByRole("button", { name: "Siguiente" }))
    expect(await within(dialog).findByText("2 filas listas, 2 con errores")).toBeTruthy()
    expect(within(dialog).getAllByText("España").length).toBeGreaterThan(0)
    expect(within(dialog).queryByText("34")).toBeNull()
    expect(within(dialog).getByText(/email: Introduce un correo electrónico válido\./u)).toBeTruthy()
    expect(within(dialog).getByText(/countryId: No hay ningún registro con el id 351/u)).toBeTruthy()
    expect(within(dialog).getByRole("button", { name: "Descargar las filas con errores" })).toBeTruthy()
    await user.click(within(dialog).getByRole("button", { name: "Importar 2 filas" }))
    expect(await within(dialog).findByText("2 creadas, 0 actualizadas, 0 con error.")).toBeTruthy()
    expect(office.customerService.rows().map((row) => row.name)).toEqual(
      expect.arrayContaining(["Atlas S.L.", "Cielo"]),
    )
  })

  test("an agent's import of the previewed rows needs a person: refused, then approved", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 2 })
    const importer = defineImport(office.customers, { match: { "E-mail": "email", País: "countryId" } })
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar clientes" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File([csv], "clientes.csv", { type: "text/csv" }))
    await user.click(await within(dialog).findByRole("button", { name: "Siguiente" }))
    const commit = await within(dialog).findByRole("button", { name: "Importar 2 filas" })
    expect(commit.dataset.agentConfirm).toBe("Importar 2 filas")
    const before = office.customerService.rows().length
    approve = false
    const press = { steps: [{ ref: "Importar 2 filas", action: "press" }] }
    expect((await confirming.act(press)).ok).toBe(false)
    expect(office.customerService.rows()).toHaveLength(before)
    approve = true
    const approved = await confirming.act(press)
    expect(approved.ok, approved.error?.message).toBe(true)
    expect(await within(dialog).findByText("2 creadas, 0 actualizadas, 0 con error.")).toBeTruthy()
    expect(office.customerService.rows()).toHaveLength(before + 2)
  })

  test("the preview shows an enum's values with the field's valueLabels", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 2, statusLabels: { active: "Activo", blocked: "Bloqueado" } })
    const importer = defineImport(office.customers, { match: { "E-mail": "email", País: "countryId" } })
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={importer} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Importar archivo" }))
    const dialog = await screen.findByRole("dialog", { name: "Importar clientes" })
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
    await user.upload(input, new File([csv], "clientes.csv", { type: "text/csv" }))
    await user.click(await within(dialog).findByRole("button", { name: "Siguiente" }))
    const table = await within(dialog).findByRole("table")
    expect(within(table).getAllByText("Activo")).toHaveLength(3)
    expect(within(table).getByText("Bloqueado")).toBeTruthy()
    expect(within(table).queryByText("active")).toBeNull()
    expect(within(table).queryByText("blocked")).toBeNull()
  })

  test("agents import valid rows, and invalid ones fail with how many and which", async () => {
    const office = backoffice({ count: 1 })
    const importer = defineImport(office.customers)
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={importer} />
      </Layer>,
    )
    await screen.findByRole("heading", { name: "Clientes" })
    const ref = refOf("resource-import")
    const row = { name: "Delta", email: "hola@delta.test", countryId: 34, status: CustomerStatus.active }
    const invalid = await agent.act({
      steps: [{ ref, action: "import", args: [{ rows: [row, { ...row, email: "x" }, { name: "" }] }] }],
    })
    expect(invalid.ok).toBe(false)
    expect(invalid.error?.message).toMatch(/import isn't valid: 2 rows aren't valid: row 2 \(email: .*\); row 3 \(/u)
    expect(office.customerService.rows()).toHaveLength(1)
    const done = await agent.act({ steps: [{ ref, action: "import", args: [{ rows: [row] }] }] })
    expect(done.ok).toBe(true)
    expect(office.customerService.rows().some((entry) => entry.name === "Delta")).toBe(true)
  })

  test("a read-only session can't open it, and agents get why", async () => {
    const office = backoffice({ count: 1, readOnly: true })
    render(
      <Layer session={office.session}>
        <ResourcePage resource={office.customers} importer={defineImport(office.customers)} />
      </Layer>,
    )
    const button = await screen.findByRole("button", { name: "Importar archivo" })
    expect(button.getAttribute("aria-disabled") ?? button.getAttribute("disabled")).not.toBeNull()
    const refused = await agent.act({
      steps: [{ ref: refOf("resource-import"), action: "import", args: [{ rows: [] }] }],
    })
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "import", kind: "unavailable" })
    expect(refused.error?.message).toContain("Solo lectura")
    await waitFor(() => expect(office.customerService.rows()).toHaveLength(1))
  })
})
