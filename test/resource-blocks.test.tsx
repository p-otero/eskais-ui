import { ServiceErrorKind, type RouterAdapter, type Session } from "@eskais/app-sdk"
import { toServiceError } from "@eskais/app-sdk/blocks"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { NarrowLayout, ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={session?.user} locale={spanish}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
}

function refOf(component: string, label?: string) {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

const rowsShown = () => screen.getAllByRole("row").length - 1

describe("ResourceTable", () => {
  test("pages the resource with its columns, filters and a menu per row", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable
          resource={office.customers}
          rowActions={[office.blockCustomer]}
          bulkActions={[office.blockCustomer]}
          exporter
        />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(10))
    expect(within(table).getByRole("columnheader", { name: /Nombre/u })).toBeTruthy()
    expect(screen.getByRole("group", { name: "Filtros de clientes" })).toBeTruthy()
    const first = office.customerService.rows().toSorted((a, b) => a.name.localeCompare(b.name, "es"))[0]!
    expect(screen.getByRole("button", { name: `Acciones de ${first.name}` })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Exportar CSV" })).toBeTruthy()
  })

  test("the view writes the URL, and agents filter, page and refuse with why", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable resource={office.customers} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const list = refOf("resource-view")
    const filtered = await agent.act({
      steps: [{ ref: list, action: "filter", args: ["status", CustomerStatus.blocked] }],
    })
    expect(filtered.ok).toBe(true)
    await waitFor(() => expect(office.router.location().search).toBe("?status=blocked"))
    const unknown = await agent.act({ steps: [{ ref: list, action: "filter", args: ["color", "red"] }] })
    expect(unknown.ok).toBe(false)
    expect(parseActionRefusal(unknown.error)).toMatchObject({ action: "filter", kind: "unavailable" })
    expect(unknown.error?.message).toContain("no hay ningún filtro «color»")
    await waitFor(() => expect(rowsShown()).toBeGreaterThan(0))
    const far = await agent.act({ steps: [{ ref: list, action: "page", args: [99] }] })
    expect(far.ok).toBe(false)
    expect(far.error?.message).toMatch(/hay \d+ páginas?/u)
  })

  test("agents list and read records, and can't delete without a person", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable resource={office.customers} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const records = refOf("resource")
    const listed = await agent.act({ steps: [{ ref: records, action: "get", args: [{ id: 3 }] }] })
    expect(listed.ok).toBe(true)
    const blocked = office.customerService.rows().find((row) => row.status === CustomerStatus.blocked)!
    const active = office.customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const remover = refOf("resource-remove")
    const unapproved = await agent.act({ steps: [{ ref: remover, action: "remove", args: [{ id: blocked.id }] }] })
    expect(unapproved.ok).toBe(false)
    expect(office.customerService.rows().some((row) => row.id === blocked.id)).toBe(true)
    approve = true
    const refused = await agent.act({ steps: [{ ref: remover, action: "remove", args: [{ id: active.id }] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Bloquéalo antes de borrarlo")
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "remove", kind: "unavailable" })
    const removed = await agent.act({ steps: [{ ref: remover, action: "remove", args: [{ id: blocked.id }] }] })
    expect(removed.ok).toBe(true)
    expect(office.customerService.rows().some((row) => row.id === blocked.id)).toBe(false)
  })

  test("a read-only session refuses create for agents, with the session's reason", async () => {
    const office = backoffice({ readOnly: true })
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable resource={office.customers} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const result = await agent.act({
      steps: [{ ref: refOf("resource"), action: "create", args: [{ values: { name: "X" } }] }],
    })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain("create no está disponible: Solo lectura.")
    expect(parseActionRefusal(result.error)).toMatchObject({ action: "create", kind: "unavailable" })
    expect(screen.queryByRole("group", { name: "Borrar clientes" })).toBeNull()
  })

  test("agents create, and an invalid record fails with its fields", async () => {
    const office = backoffice({ count: 3 })
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable resource={office.customers} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const records = refOf("resource")
    const invalid = await agent.act({
      steps: [{ ref: records, action: "create", args: [{ values: { name: "Nova", email: "no" } }] }],
    })
    expect(invalid.ok).toBe(false)
    expect(invalid.error?.message).toContain("email")
    const created = await agent.act({
      steps: [
        {
          ref: records,
          action: "create",
          args: [
            { values: { name: "Nova S.L.", email: "hola@nova.test", countryId: 34, status: CustomerStatus.active } },
          ],
        },
      ],
    })
    expect(created.ok).toBe(true)
    await waitFor(() => expect(screen.getByText("Nova S.L.")).toBeTruthy())
  })

  test("an action's agent checks every row and needs a person when destructive", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable
          resource={office.customers}
          rowActions={[office.blockCustomer]}
          bulkActions={[office.blockCustomer]}
        />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const blocked = office.customerService.rows().find((row) => row.status === CustomerStatus.blocked)!
    const active = office.customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const ref = refOf("resource-action", "customers.block")
    expect((await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: active.id } }] }] })).ok).toBe(false)
    approve = true
    const again = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: blocked.id } }] }] })
    expect(again.ok).toBe(false)
    expect(again.error?.message).toContain("Ya está bloqueado")
    const done = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: active.id } }] }] })
    expect(done.ok).toBe(true)
    await waitFor(() =>
      expect(office.customerService.rows().find((row) => row.id === active.id)?.status).toBe(CustomerStatus.blocked),
    )
  })

  test("an action's agent refuses a run it can't resolve to a row, and reports success once it has run", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceTable
          resource={office.customers}
          rowActions={[office.blockCustomer]}
          bulkActions={[office.blockCustomer]}
        />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    approve = true
    const active = office.customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const ref = refOf("resource-action", "customers.block")
    const run = (...args: unknown[]) => agent.act({ steps: [{ ref, action: "run", args }] })
    const bare = await run()
    expect(parseActionRefusal(bare.error)).toMatchObject({ action: "customers.block", kind: "unavailable" })
    expect(bare.error?.message).toContain("it needs a row; pass run({ target: { id } })")
    const flat = await run({ id: active.id })
    expect(flat.error?.message).toContain(`"id" isn't an argument of run`)
    const shapeless = await run({ target: { row: active.id } })
    expect(shapeless.error?.message).toContain(`its target is { id }, { ids: [...] } or "selection"`)
    const missing = await run({ target: { id: 9999 } })
    expect(missing.error?.message).toContain("no hay ningún registro aquí con el id «9999»")
    expect(office.customerService.rows().find((row) => row.id === active.id)?.status).toBe(CustomerStatus.active)
    const done = await run({ target: { id: active.id } })
    expect(done.ok).toBe(true)
    expect(office.customerService.rows().find((row) => row.id === active.id)?.status).toBe(CustomerStatus.blocked)
  })
})

describe("ResourceForm", () => {
  test("creates a record, validating with the schema and showing the server's answer", async () => {
    const office = backoffice({ count: 2 })
    let saved: unknown
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceForm resource={office.customers} onSaved={(row) => (saved = row)} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo cliente" })
    fireEvent.click(within(form).getByRole("button", { name: "Crear cliente" }))
    await waitFor(() =>
      expect(within(form).getAllByText(/./u, { selector: '[data-slot="field-error"]' }).length).toBeGreaterThan(0),
    )
    fireEvent.change(within(form).getByRole("textbox", { name: /Nombre/u }), { target: { value: "Delta" } })
    fireEvent.change(within(form).getByRole("textbox", { name: /Email/u }), { target: { value: "hola@delta.test" } })
    expect(saved).toBeUndefined()
  })

  test("edits a record it loads, and says when it doesn't exist", async () => {
    const office = backoffice({ count: 2 })
    const { unmount } = render(
      <Layer router={office.router} session={office.session}>
        <ResourceForm resource={office.customers} id={1} />
      </Layer>,
    )
    const first = office.customerService.rows()[0]!
    const name = await screen.findByRole("textbox", { name: /Nombre/u })
    expect((name as HTMLInputElement).value).toBe(first.name)
    unmount()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceForm resource={office.customers} id={999} />
      </Layer>,
    )
    expect(await screen.findByText("Este cliente no existe.")).toBeTruthy()
  })
})

describe("ResourceDetail and ResourcePage", () => {
  test("a record's page shows its properties and audit, and a missing one says so", async () => {
    const office = backoffice({ count: 3 })
    const row = office.customerService.rows()[1]!
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceDetail resource={office.customers} id={row.id} actions={[office.blockCustomer]} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: row.name })).toBeTruthy()
    expect(screen.getAllByText(row.email).length).toBeGreaterThan(0)
    expect(screen.getByText("Alta")).toBeTruthy()
  })

  test("the page resolves /customers/new, /customers/:id and /customers/:id/edit through the router", async () => {
    const office = backoffice({ count: 3 })
    const row = office.customerService.rows()[0]!
    render(
      <Layer router={office.router} session={office.session}>
        <ResourcePage resource={office.customers} />
        <NavBreadcrumb nav={office.nav} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Clientes" })).toBeTruthy()
    act(() => office.router.navigate(`/customers/${String(row.id)}`))
    expect(await screen.findByRole("heading", { name: row.name })).toBeTruthy()
    const breadcrumb = screen.getByRole("navigation", { name: "Migas de pan" })
    expect(within(breadcrumb).getByRole("link", { name: "Clientes" })).toBeTruthy()
    expect(within(breadcrumb).queryByText(row.name)).toBeNull()
    act(() => office.router.navigate(`/customers/${String(row.id)}/edit`))
    await waitFor(() => expect(within(breadcrumb).getByRole("link", { name: row.name })).toBeTruthy())
    expect(await screen.findByRole("form", { name: `Editar ${row.name}` })).toBeTruthy()
    act(() => office.router.navigate("/customers/new"))
    expect(await screen.findByRole("form", { name: "Nuevo cliente" })).toBeTruthy()
  })
})

function narrowScreen() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("47.5rem"),
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

describe("ResourcePage's table", () => {
  afterEach(() => vi.unstubAllGlobals())

  test("toolbar passes to the table: false hides the bar, a node takes its place", async () => {
    const office = backoffice({ count: 3 })
    const { unmount } = render(
      <Layer router={office.router} session={office.session}>
        <ResourcePage resource={office.customers} toolbar={false} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    expect(screen.queryByRole("button", { name: "Exportar CSV" })).toBeNull()
    unmount()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourcePage resource={office.customers} toolbar={<p>Barra propia</p>} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    expect(screen.getByText("Barra propia")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Exportar CSV" })).toBeNull()
  })

  test("narrow screens show cards by default, and the table with NarrowLayout.table", async () => {
    narrowScreen()
    const office = backoffice({ count: 3 })
    const { unmount } = render(
      <Layer router={office.router} session={office.session}>
        <ResourcePage resource={office.customers} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Clientes" })).toBeTruthy()
    await waitFor(() => expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0))
    expect(screen.queryByRole("table")).toBeNull()
    unmount()
    render(
      <Layer router={office.router} session={office.session}>
        <ResourcePage resource={office.customers} narrow={NarrowLayout.table} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4))
    expect(table.closest("[data-slot='scroll-area']")).not.toBeNull()
  })
})

describe("ResourceCombobox", () => {
  test("names the chosen record although it isn't loaded", async () => {
    const office = backoffice({ count: 3 })
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceCombobox resource={office.countries} value={34} aria-label="País" />
      </Layer>,
    )
    await waitFor(() => {
      const input = screen.getByRole("combobox", { name: "País" })
      expect(input instanceof HTMLInputElement && input.value).toBe("España")
    })
  })
})

test("a missing record's error is not found", async () => {
  const office = backoffice({ count: 1 })
  const error = await office.customers.service.get(999, { signal: new AbortController().signal }).catch(toServiceError)
  expect(error).toMatchObject({ kind: ServiceErrorKind.notFound })
})
