import es from "@eskais/app-sdk/locales/es.json"
import {
  defineAction,
  defineApp,
  defineLocale,
  defineNav,
  defineResource,
  defineView,
  Hidden,
  memoryRouter,
  msg,
  navItem,
  ResourceAction,
  SortDirection,
  TextFormat,
  type AnyApp,
  type CanContext,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer, useDialogs } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { text } from "@/components/ui/fields"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavGuard, NavScreen } from "@/components/ui/nav-screen"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"

import { spanish } from "../packages/app-sdk/test/fixtures/locales"
import { backoffice, CustomerStatus, Permission as Office } from "./fixtures/backoffice"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

const Role = { manager: "manager", clerk: "clerk", viewer: "viewer" } as const
type Role = (typeof Role)[keyof typeof Role]
const Permission = {
  write: Office.customersWrite,
  audit: "customers.audit",
  approve: "customers.approve",
  settingsRead: Office.settingsRead,
} as const

const held = {
  [Role.viewer]: [],
  [Role.clerk]: [Permission.write],
  [Role.manager]: [Permission.write, Permission.audit, Permission.approve, Permission.settingsRead],
} as const satisfies Record<Role, readonly string[]>

type Person = { name: string; permissions: readonly string[] }
const person = (role: Role): Person => ({ name: "Ana", permissions: held[role] })

function audited(office: ReturnType<typeof backoffice>, viewerReason?: string) {
  const { service, fields } = office.customers
  const writes = ({ has }: CanContext) => has(Permission.write)
  const customers = defineResource("customers", {
    one: "Cliente",
    other: "Clientes",
    service,
    title: (row) => row.name,
    fields: {
      ...fields,
      email: text({
        label: "Email",
        format: TextFormat.email,
        required: true,
        can: ({ has }) => has(Permission.audit) || Hidden,
      }),
    },
    defaultSort: [{ field: "name", direction: SortDirection.asc }],
    can: { create: writes, update: writes, remove: writes, export: writes, import: writes },
  })
  const approveCustomer = defineAction(customers, {
    id: "customers.approve",
    label: "Aprobar",
    can: ({ row, has }) =>
      !has(Permission.approve)
        ? viewerReason !== undefined && { allowed: false, reason: viewerReason }
        : row?.status !== CustomerStatus.blocked || { allowed: false, reason: "Ya está bloqueado." },
    run: () => Promise.resolve(),
  })
  const app = defineApp({ resources: [customers], actions: [approveCustomer], permissions: Permission })
  return { customers, approveCustomer, app }
}

function Layer({
  children,
  router,
  app,
  user,
}: {
  children: ReactNode
  router: RouterAdapter
  app?: AnyApp
  user?: Person
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} app={app} user={user} locale={spanish}>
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
  test("a viewer's New, edit, delete and approval are off with why, and no audited column or field shows", async () => {
    const office = backoffice({ count: 5 })
    const { customers, approveCustomer, app } = audited(office)
    render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.viewer)}>
        <ResourcePage
          resource={customers}
          rowActions={[approveCustomer, ResourceAction.update, ResourceAction.remove]}
        />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1))
    expect(screen.getByRole("button", { name: "Nuevo cliente" }).getAttribute("aria-disabled")).toBe("true")
    expect(within(table).queryByRole("columnheader", { name: /Email/u })).toBeNull()
    const first = office.customerService.rows().toSorted((a, b) => a.name.localeCompare(b.name, "es"))[0]!
    fireEvent.click(screen.getByRole("button", { name: `Acciones de ${first.name}` }))
    const menu = await screen.findByRole("menu")
    expect(within(menu).getByRole("menuitem", { name: "Editar" }).getAttribute("aria-disabled")).toBe("true")
    expect(within(menu).getByRole("menuitem", { name: "Eliminar" }).getAttribute("aria-disabled")).toBe("true")
    expect(within(menu).getByRole("menuitem", { name: "Aprobar" }).getAttribute("aria-disabled")).toBe("true")
  })

  test("a manager sees the audited column and field, and a clerk's form leaves the field out", async () => {
    const office = backoffice({ count: 3 })
    const { customers, app } = audited(office)
    const { unmount } = render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.manager)}>
        <ResourceTable resource={customers} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Clientes" })
    expect(within(table).getByRole("columnheader", { name: /Email/u })).toBeTruthy()
    unmount()
    render(
      <Layer router={memoryRouter("/customers/new")} app={app} user={person(Role.clerk)}>
        <ResourceForm resource={customers} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Nuevo cliente" })
    expect(within(form).getByRole("textbox", { name: /Nombre/u })).toBeTruthy()
    expect(within(form).queryByRole("textbox", { name: /Email/u })).toBeNull()
  })

  test("agents are refused with why: a permission the person lacks, a row `can` refuses, a create for a viewer", async () => {
    const office = backoffice({ count: 6 })
    const { customers, approveCustomer, app } = audited(office)
    const view = render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.clerk)}>
        <ResourceTable resource={customers} rowActions={[approveCustomer]} bulkActions={[approveCustomer]} />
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
    expect(lacking.error?.message).toContain("Se ha rechazado customers.approve: No tienes permiso.")
    expect(parseActionRefusal(lacking.error)).toMatchObject({ action: "customers.approve", kind: "refused" })
    view.unmount()

    render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.manager)}>
        <ResourceTable resource={customers} rowActions={[approveCustomer]} bulkActions={[approveCustomer]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const row = await run(blocked.id)
    expect(row.ok).toBe(false)
    expect(row.error?.message).toContain("Ya está bloqueado")
    expect((await run(active.id)).ok).toBe(true)
    cleanup()

    render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.viewer)}>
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

  test("a `can`'s reason fails an agent's step, worded in the layer's language", async () => {
    const office = backoffice({ count: 6 })
    const { customers, approveCustomer, app } = audited(office, "Tu rol solo puede consultar.")
    render(
      <Layer router={memoryRouter("/customers")} app={app} user={person(Role.viewer)}>
        <ResourceTable resource={customers} rowActions={[approveCustomer]} bulkActions={[approveCustomer]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const id = office.customerService.rows()[0]!.id
    const result = await agent.act({
      steps: [{ ref: refOf("resource-action", "customers.approve"), action: "run", args: [{ target: { id } }] }],
    })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain("Se ha rechazado customers.approve: Tu rol solo puede consultar.")
    expect(parseActionRefusal(result.error)).toMatchObject({ action: "customers.approve", kind: "refused" })
  })
})

describe("route guards", () => {
  test("a screen the session may not open shows the forbidden page from the locale, and one it may shows", async () => {
    const office = backoffice({ count: 3 })
    const { customers, app } = audited(office)
    const router = memoryRouter("/customers/new")
    const nav = defineNav({
      items: [
        navItem(customers),
        { id: "settings", label: "Ajustes", to: "/settings", can: ({ has }) => has(Permission.settingsRead) },
      ],
    })
    render(
      <Layer router={router} app={app} user={person(Role.viewer)}>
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
    const { customers, app } = audited(office)
    const router = memoryRouter("/customers")
    const view = defineView(customers)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <DataLayer client={client} router={router} app={app} user={person(Role.manager)} locale={spanish}>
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
    const { customers, app } = audited(office)
    const worded = defineLocale("es", {
      base: es,
      messages: { customers: { newCount: "{count, plural, one {# cliente nuevo} other {# clientes nuevos}}" } },
    })
    const sinces: Date[] = []
    render(
      <DataLayer
        client={new QueryClient()}
        router={memoryRouter("/customers")}
        app={app}
        user={person(Role.manager)}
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
