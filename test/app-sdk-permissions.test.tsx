import es from "@eskais/app-sdk/locales/es.json"
import {
  defineAction,
  defineLocale,
  defineNav,
  definePermissions,
  defineResource,
  defineView,
  memoryRouter,
  msg,
  navItem,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer, useDialogs } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavGuard, NavScreen } from "@/components/ui/nav-screen"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"

import { spanish } from "../packages/app-sdk/test/fixtures/locales"
import { backoffice, CustomerStatus, type Customer } from "./fixtures/backoffice"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

const Op = { view: "view", edit: "edit", approve: "approve", audit: "audit" } as const
const Role = { manager: "manager", clerk: "clerk", viewer: "viewer" } as const
type Claims = { roles: readonly string[] }

const permissions = definePermissions({
  operations: Op,
  uses: {
    list: Op.view,
    export: Op.view,
    create: Op.edit,
    update: Op.edit,
    remove: Op.edit,
    "settings.read": Op.audit,
  },
  roles: (claims: Claims) => claims.roles,
  rules: {
    roles: {
      [Role.manager]: { view: true, edit: true, approve: true, audit: true },
      [Role.clerk]: { view: true, edit: true },
      [Role.viewer]: { view: true },
    },
    resources: {
      customers: {
        approve: (_context, row?: Customer) =>
          row === undefined || row.status === CustomerStatus.active || { allowed: false, reason: "Ya está bloqueado." },
      },
    },
  },
})

const sessionOf = (...roles: string[]) => permissions.session({ user: { name: "Ana" }, claims: { roles } })

function audited(office: ReturnType<typeof backoffice>) {
  const customers = defineResource<Customer>()({
    ...office.customers.options,
    key: "customers",
    columns: [{ key: "name", sortable: true }, { key: "email", requires: Op.audit }, { key: "status" }],
    fields: [{ key: "name" }, { key: "email", requires: Op.audit }, { key: "countryId" }, { key: "status" }],
  })
  const approveCustomer = defineAction<Customer>({
    id: "customers.approve",
    label: "Aprobar",
    resource: customers,
    requires: Op.approve,
    run: () => Promise.resolve(),
  })
  return { customers, approveCustomer }
}

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} session={session} locale={spanish}>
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

describe("permissions in the blocks", () => {
  test("a viewer gets no New, no edit or delete, a disabled approval and no audited column or field", async () => {
    const office = backoffice({ count: 5 })
    const { customers, approveCustomer } = audited(office)
    render(
      <Layer router={memoryRouter("/customers")} session={sessionOf(Role.viewer)}>
        <ResourcePage resource={customers} rowActions={[approveCustomer]} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1))
    expect(screen.queryByRole("button", { name: "Nuevo cliente" })).toBeNull()
    expect(within(table).queryByRole("columnheader", { name: /Email/u })).toBeNull()
    const first = office.customerService.rows().toSorted((a, b) => a.name.localeCompare(b.name, "es"))[0]!
    fireEvent.click(screen.getByRole("button", { name: `Acciones de ${first.name}` }))
    const menu = await screen.findByRole("menu")
    expect(within(menu).queryByRole("menuitem", { name: "Editar" })).toBeNull()
    expect(within(menu).queryByRole("menuitem", { name: "Borrar" })).toBeNull()
    expect(within(menu).getByRole("menuitem", { name: "Aprobar" }).getAttribute("aria-disabled")).toBe("true")
  })

  test("a manager sees the audited column and field, and a clerk's form leaves the field out", async () => {
    const office = backoffice({ count: 3 })
    const { customers } = audited(office)
    const { unmount } = render(
      <Layer router={memoryRouter("/customers")} session={sessionOf(Role.manager)}>
        <ResourceTable resource={customers} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    expect(within(table).getByRole("columnheader", { name: /Email/u })).toBeTruthy()
    unmount()
    render(
      <Layer router={memoryRouter("/customers/new")} session={sessionOf(Role.clerk)}>
        <ResourceForm resource={customers} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo cliente" })
    expect(within(form).getByRole("textbox", { name: /Nombre/u })).toBeTruthy()
    expect(within(form).queryByRole("textbox", { name: /Email/u })).toBeNull()
  })

  test("agents are refused with why: an approval the role lacks, a row the rule refuses, a create for a viewer", async () => {
    const office = backoffice({ count: 6 })
    const { customers, approveCustomer } = audited(office)
    const view = render(
      <Layer router={memoryRouter("/customers")} session={sessionOf(Role.clerk)}>
        <ResourceTable resource={customers} actions={[approveCustomer]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const active = office.customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const blocked = office.customerService.rows().find((row) => row.status === CustomerStatus.blocked)!
    const run = (id: number) =>
      agent.act({
        steps: [{ ref: refOf("resource-action", "customers.approve"), action: "run", args: [{ target: { id } }] }],
      })
    const lacking = await run(active.id)
    expect(lacking.ok).toBe(false)
    expect(lacking.error?.message).toBe(
      "customers.approve no está disponible: No tienes permiso. [unavailable:customers.approve]",
    )
    expect(parseActionRefusal(lacking.error)).toMatchObject({ action: "customers.approve", kind: "unavailable" })
    view.unmount()

    render(
      <Layer router={memoryRouter("/customers")} session={sessionOf(Role.manager)}>
        <ResourceTable resource={customers} actions={[approveCustomer]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const row = await run(blocked.id)
    expect(row.ok).toBe(false)
    expect(row.error?.message).toContain("Ya está bloqueado")
    expect((await run(active.id)).ok).toBe(true)
    cleanup()

    render(
      <Layer router={memoryRouter("/customers")} session={sessionOf(Role.viewer)}>
        <ResourceTable resource={customers} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const create = await agent.act({
      steps: [{ ref: refOf("resource"), action: "create", args: [{ values: { name: "X" } }] }],
    })
    expect(create.ok).toBe(false)
    expect(create.error?.message).toContain("create no está disponible: No tienes permiso.")
  })

  test("a role's otherwise reason fails an agent's step, worded in the layer's language", async () => {
    const office = backoffice({ count: 6 })
    const viewerOnly = definePermissions({
      ...permissions.options,
      rules: {
        roles: { ...permissions.options.rules?.roles, [Role.viewer]: { view: true } },
        otherwise: { [Role.viewer]: () => ({ allowed: false, reason: "Tu rol solo puede consultar." }) },
      },
    })
    const { customers, approveCustomer } = audited(office)
    render(
      <Layer
        router={memoryRouter("/customers")}
        session={viewerOnly.session({ user: { name: "Ana" }, claims: { roles: [Role.viewer] } })}
      >
        <ResourceTable resource={customers} actions={[approveCustomer]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const id = office.customerService.rows()[0]!.id
    const result = await agent.act({
      steps: [{ ref: refOf("resource-action", "customers.approve"), action: "run", args: [{ target: { id } }] }],
    })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toBe(
      "customers.approve no está disponible: Tu rol solo puede consultar. [unavailable:customers.approve]",
    )
    expect(parseActionRefusal(result.error)).toEqual({
      action: "customers.approve",
      kind: "unavailable",
      text: "customers.approve no está disponible: Tu rol solo puede consultar.",
      reason: undefined,
    })
  })
})

describe("route guards", () => {
  test("a screen the session may not open shows the forbidden page from the locale, and one it may shows", async () => {
    const office = backoffice({ count: 3 })
    const { customers } = audited(office)
    const router = memoryRouter("/customers/new")
    const nav = defineNav({
      items: [navItem(customers), { id: "settings", label: "Ajustes", to: "/settings", can: "settings.read" }],
    })
    render(
      <Layer router={router} session={sessionOf(Role.viewer)}>
        <NavScreen nav={nav} />
        <NavGuard nav={nav} pathname="/settings">
          <p>Ajustes de la cuenta</p>
        </NavGuard>
      </Layer>,
    )
    const headings = await screen.findAllByRole("heading", { name: "No tienes acceso a esta página." })
    expect(headings).toHaveLength(2)
    expect(screen.getAllByText("No tienes permiso")).toHaveLength(2)
    expect(screen.queryByText("Ajustes de la cuenta")).toBeNull()
    act(() => router.navigate("/customers"))
    await screen.findByRole("table", { name: "Clientes" })
  })
})

describe("new rows", () => {
  test("a background reload holds new rows behind a banner, then shows them with the selection kept", async () => {
    const office = backoffice({ count: 4 })
    const { customers } = audited(office)
    const router = memoryRouter("/customers")
    const view = defineView(customers)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <DataLayer client={client} router={router} session={sessionOf(Role.manager)} locale={spanish}>
        <ResourceTable resource={customers} view={view} />
      </DataLayer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(5))
    const names = () =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent)
    const before = names()
    const picked = office.customerService.rows()[1]!
    act(() => view.selection.toggle(String(picked.id), true))
    await office.customerService.create(
      { name: "Aaron Nuevo", email: "aaron@nuevo.test", countryId: 34, status: CustomerStatus.active },
      { signal: new AbortController().signal },
    )
    await new Promise((resolve) => setTimeout(resolve, 2))
    await act(() => client.refetchQueries({ queryKey: customers.queryKey, type: "active" }))
    const banner = await screen.findByRole("button", { name: "Mostrar 1 fila nueva" })
    expect(names()).toEqual(before)
    fireEvent.click(banner)
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(6))
    expect(names()[0]).toContain("Aaron Nuevo")
    expect(screen.queryByRole("button", { name: "Mostrar 1 fila nueva" })).toBeNull()
    expect(view.selection.has(String(picked.id))).toBe(true)
  })

  test("a count of its own, in the app's words, shows the notice and an agent's press reads the list again", async () => {
    const office = backoffice({ count: 4 })
    const { customers } = audited(office)
    const worded = defineLocale("es", {
      base: es,
      messages: { customers: { newCount: "{count, plural, one {# cliente nuevo} other {# clientes nuevos}}" } },
    })
    const sinces: Date[] = []
    render(
      <DataLayer
        client={new QueryClient()}
        router={memoryRouter("/customers")}
        session={sessionOf(Role.manager)}
        locale={worded}
      >
        <ResourceTable
          resource={customers}
          refresh={{
            newRowsCount: {
              key: "new-customers",
              interval: 40,
              label: msg("customers.newCount"),
              count: async ({ since }) => {
                sinces.push(since)
                const rows = await office.customerService.list(
                  { filter: {}, sort: [], size: 100, position: { page: 1 } },
                  { signal: new AbortController().signal },
                )
                return rows.items.filter((row) => Date.parse(row.createdAt) > since.getTime()).length
              },
            },
          }}
        />
      </DataLayer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(5))
    await new Promise((resolve) => setTimeout(resolve, 2))
    await office.customerService.create(
      { name: "Aaron Nuevo", email: "aaron@nuevo.test", countryId: 34, status: CustomerStatus.active },
      { signal: new AbortController().signal },
    )
    expect(await screen.findByRole("button", { name: "1 cliente nuevo" })).toBeTruthy()
    expect(within(table).getAllByRole("row")).toHaveLength(5)

    const shown = await agent.act({ steps: [{ ref: "1 cliente nuevo", action: "press" }] })
    expect(shown.ok, shown.error?.message).toBe(true)
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(6))
    expect(screen.queryByRole("button", { name: "1 cliente nuevo" })).toBeNull()
    const read = sinces.length
    await waitFor(() => expect(sinces.length).toBeGreaterThan(read))
    expect(sinces.at(-1)!.getTime()).toBeGreaterThan(sinces[0]!.getTime())
  })
})

function Asker({ onAnswer }: { onAnswer: (answer: unknown) => void }) {
  const dialogs = useDialogs()
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void dialogs
            .confirm({ title: "¿Borrar el pedido?", description: "No se puede deshacer.", tone: "destructive" })
            .then(onAnswer)
        }
      >
        Borrar
      </button>
      <button type="button" onClick={() => void dialogs.prompt({ title: "Motivo", required: true }).then(onAnswer)}>
        Motivo
      </button>
      <button type="button" onClick={() => void dialogs.alert({ title: "Hecho" }).then(onAnswer)}>
        Avisar
      </button>
    </>
  )
}

describe("useDialogs", () => {
  test("confirm resolves true, Escape resolves false, and a destructive confirm carries data-agent-confirm", async () => {
    const answers: unknown[] = []
    render(
      <Layer router={memoryRouter("/")}>
        <Asker onAnswer={(answer) => answers.push(answer)} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Borrar" }))
    const dialog = await screen.findByRole("alertdialog", { name: "¿Borrar el pedido?" })
    const confirm = within(dialog).getByRole("button", { name: "Confirmar" })
    expect(confirm.getAttribute("data-agent-confirm")).toBe("No se puede deshacer.")
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBeTruthy()
    fireEvent.click(confirm)
    await waitFor(() => expect(answers).toEqual([true]))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())

    fireEvent.click(screen.getByRole("button", { name: "Borrar" }))
    const again = await screen.findByRole("alertdialog", { name: "¿Borrar el pedido?" })
    fireEvent.keyDown(again, { key: "Escape" })
    await waitFor(() => expect(answers).toEqual([true, false]))
  })

  test("one dialog at a time: a prompt waits for the alert before it, and gives its text", async () => {
    const answers: unknown[] = []
    render(
      <Layer router={memoryRouter("/")}>
        <Asker onAnswer={(answer) => answers.push(answer)} />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Avisar" }))
    fireEvent.click(screen.getByRole("button", { name: "Motivo" }))
    const alert = await screen.findByRole("alertdialog", { name: "Hecho" })
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1)
    expect(within(alert).queryByRole("button", { name: "Cancelar" })).toBeNull()
    fireEvent.click(within(alert).getByRole("button", { name: "Aceptar" }))
    const prompt = await screen.findByRole("alertdialog", { name: "Motivo" })
    expect(answers).toEqual([undefined])
    const confirm = within(prompt).getByRole("button", { name: "Confirmar" })
    expect(confirm.hasAttribute("disabled") || confirm.getAttribute("aria-disabled") === "true").toBe(true)
    await userEvent.type(within(prompt).getByRole("textbox", { name: "Motivo" }), "Retraso")
    fireEvent.click(within(prompt).getByRole("button", { name: "Confirmar" }))
    await waitFor(() => expect(answers).toEqual([undefined, "Retraso"]))
  })
})
