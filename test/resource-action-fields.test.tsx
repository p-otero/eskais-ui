import es from "@eskais/app-sdk/locales/es.json"
import {
  ActionScope,
  ActionTargetKind,
  createSession,
  defineAction,
  defineErrors,
  defineLocale,
  defineResource,
  FieldKind,
  matches,
  memoryRouter,
  memoryService,
  msg,
  type ActionTarget,
  type CallContext,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { axeViolations } from "./axe"
import { backoffice, CustomerStatus, type Customer } from "./fixtures/backoffice"

const agent = createAgent({ allow: () => true })

const rowTarget = (row: Customer): ActionTarget<Customer> => ({ kind: ActionTargetKind.row, row })

afterEach(cleanup)

const spanish = defineLocale("es", {
  base: es,
  messages: {
    members: { activate: "Activar", deactivate: "Desactivar", sure: "¿Activar a {name}?" },
  },
})

function Layer({ children, session }: { children: ReactNode; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/members")}
      locale={spanish}
      errors={defineErrors({ retry: { attempts: 0 } })}
      {...(session ? { session } : {})}
    >
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const inviteInput = z.object({
  email: z.email().meta({ title: "Correo" }),
  role: z.string().meta({ title: "Rol" }),
  password: z.string().min(8).meta({ title: "Contraseña" }),
})
type Invite = z.infer<typeof inviteInput>

function inviteAction(sent: Invite[]) {
  return defineAction<unknown, Invite>({
    id: "members.invite",
    label: "Invitar",
    input: inviteInput,
    fields: {
      role: {
        as: FieldKind.radio,
        options: () =>
          Promise.resolve([
            { value: "admin", label: "Administración" },
            { value: "member", label: "Miembro" },
          ]),
      },
      password: { as: FieldKind.password },
      repeat: { label: "Repite la contraseña", as: FieldKind.password, transient: true, validate: matches("password") },
    },
    run: (_target, input) => {
      sent.push(input)
      return Promise.resolve()
    },
    success: "Invitación enviada",
  })
}

function refOf(component: string, label?: string) {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

const typeInto = (name: RegExp, value: string) => fireEvent.input(screen.getByLabelText(name), { target: { value } })

describe("an action's declared fields", () => {
  test("loads options, masks passwords and checks a transient repeat that's never sent", async () => {
    const sent: Invite[] = []
    const { container } = render(
      <Layer>
        <ActionForm action={inviteAction(sent)} defaults={{ email: "", role: "", password: "", repeat: "" }} />
      </Layer>,
    )
    const admin = await screen.findByRole("radio", { name: "Administración" })
    expect(screen.getByLabelText(/^Contraseña/u).getAttribute("type")).toBe("password")
    const repeat = screen.getByLabelText(/Repite la contraseña/u)
    expect(repeat.getAttribute("type")).toBe("password")
    typeInto(/Correo/u, "ana@example.test")
    fireEvent.click(admin)
    typeInto(/^Contraseña/u, "secreto123")
    typeInto(/Repite la contraseña/u, "secreto12")
    fireEvent.blur(repeat)
    expect(await screen.findByText("Los dos valores no coinciden.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Invitar" }))
    await waitFor(() => expect(repeat.getAttribute("aria-invalid")).toBe("true"))
    expect(sent).toEqual([])
    expect(await axeViolations(container)).toEqual([])
    typeInto(/Repite la contraseña/u, "secreto123")
    fireEvent.click(screen.getByRole("button", { name: "Invitar" }))
    expect(await screen.findByText("Invitación enviada")).toBeTruthy()
    expect(sent).toEqual([{ email: "ana@example.test", role: "admin", password: "secreto123" }])
  })

  test("an agent's submit fails on the field's check, worded, and runs once it passes", async () => {
    const sent: Invite[] = []
    render(
      <Layer>
        <ActionForm action={inviteAction(sent)} defaults={{ email: "", role: "", password: "", repeat: "" }} />
      </Layer>,
    )
    await screen.findByRole("radio", { name: "Administración" })
    const ref = refOf("action-form")
    const values = { email: "ana@example.test", role: "member", password: "secreto123" }
    const refused = await agent.act({ steps: [{ ref, action: "submit", args: [{ ...values, repeat: "otra" }] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Los dos valores no coinciden.")
    expect(sent).toEqual([])
    const done = await agent.act({ steps: [{ ref, action: "submit", args: [{ ...values, repeat: "secreto123" }] }] })
    expect(done.ok).toBe(true)
    expect(sent).toEqual([values])
  })

  test("ResourceActionButton passes the fields to show and fields of its own to its form", async () => {
    const sent: unknown[] = []
    const note = defineAction<unknown, { body: string; internal?: boolean | undefined }>({
      id: "tickets.note",
      label: "Nota",
      input: z.object({ body: z.string().min(1).meta({ title: "Texto" }), internal: z.boolean().optional() }),
      run: (_target, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ResourceActionButton action={note} fields={["body"]} />
        <ResourceActionButton
          action={note}
          form={
            <FormField name="body" label="Nota propia">
              <Input />
            </FormField>
          }
        >
          Nota propia
        </ResourceActionButton>
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Nota" }))
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByRole("textbox", { name: /Texto/u })).toBeTruthy()
    expect(within(dialog).queryByRole("switch")).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Nota propia" }))
    const own = await screen.findByRole("dialog")
    fireEvent.input(within(own).getByRole("textbox", { name: "Nota propia" }), { target: { value: "Hola" } })
    fireEvent.click(within(own).getByRole("button", { name: "Nota" }))
    await waitFor(() => expect(sent).toEqual([{ body: "Hola" }]))
  })
})

describe("transient resource fields", () => {
  const account = z.object({ id: z.number(), email: z.email().meta({ title: "Correo" }) })
  type Account = z.infer<typeof account>

  function accounts() {
    const service = memoryService(account, { rows: [] })
    const resource = defineResource<Account>()({
      key: "accounts",
      label: { one: "Cuenta", other: "Cuentas" },
      schema: account,
      createSchema: z.strictObject({ email: z.email() }),
      service,
      title: (row) => row.email,
      fields: [
        { key: "email" },
        { key: "emailAgain", label: "Repite el correo", transient: true, validate: matches("email") },
      ],
    })
    return { resource, service }
  }

  test("is checked on blur and submit, and the save never gets it", async () => {
    const { resource, service } = accounts()
    render(
      <Layer>
        <ResourceForm resource={resource} draft={false} />
      </Layer>,
    )
    typeInto(/^Correo/u, "ana@example.test")
    const again = screen.getByLabelText(/Repite el correo/u)
    fireEvent.input(again, { target: { value: "ana@example.tes" } })
    fireEvent.blur(again)
    expect(await screen.findByText("Los dos valores no coinciden.")).toBeTruthy()
    fireEvent.input(again, { target: { value: "ana@example.test" } })
    fireEvent.blur(again)
    await waitFor(() => expect(screen.queryByText("Los dos valores no coinciden.")).toBeNull())
    fireEvent.input(again, { target: { value: "otra@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(again.getAttribute("aria-invalid")).toBe("true"))
    expect(service.rows()).toEqual([])
    fireEvent.input(again, { target: { value: "ana@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(service.rows()).toHaveLength(1))
    expect(service.rows()[0]).not.toHaveProperty("emailAgain")
    expect(service.rows()[0]?.email).toBe("ana@example.test")
  })
})

function toggles(office: ReturnType<typeof backoffice>) {
  const ran: number[] = []
  const unblock = defineAction<Customer>({
    id: "customers.unblock",
    label: "Desbloquear",
    resource: office.customers,
    scope: [ActionScope.row],
    visible: (row) => row?.status === CustomerStatus.blocked,
    run: (target) => {
      if (target.kind === ActionTargetKind.row) ran.push(target.row.id)
      return Promise.resolve()
    },
  })
  const toggle = defineAction<Customer>({
    id: "customers.toggle",
    resource: office.customers,
    label: (row) => (row?.status === CustomerStatus.active ? msg("members.deactivate") : msg("members.activate")),
    confirm: { title: (row) => msg("members.sure", { name: row?.name ?? "" }) },
    run: () => Promise.resolve(),
  })
  return { unblock, toggle, ran }
}

describe("row-dependent actions", () => {
  test("the menu leaves out a row's hidden action and words each label for its row", async () => {
    const office = backoffice({ count: 12 })
    const { unblock, toggle } = toggles(office)
    render(
      <Layer>
        <ResourceTable resource={office.customers} actions={[unblock, toggle]} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const rows = office.customerService.rows()
    const active = rows.find((row) => row.status === CustomerStatus.active)!
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    await waitFor(() => expect(screen.getByRole("button", { name: `Acciones de ${active.name}` })).toBeTruthy())
    fireEvent.click(screen.getByRole("button", { name: `Acciones de ${active.name}` }))
    const activeMenu = await screen.findByRole("menu")
    expect(within(activeMenu).queryByRole("menuitem", { name: "Desbloquear" })).toBeNull()
    expect(within(activeMenu).getByRole("menuitem", { name: "Desactivar" })).toBeTruthy()
    fireEvent.keyDown(activeMenu, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: `Acciones de ${blocked.name}` }))
    const blockedMenu = await screen.findByRole("menu")
    expect(within(blockedMenu).getByRole("menuitem", { name: "Desbloquear" })).toBeTruthy()
    fireEvent.click(within(blockedMenu).getByRole("menuitem", { name: "Activar" }))
    expect(await screen.findByRole("alertdialog", { name: `¿Activar a ${blocked.name}?` })).toBeTruthy()
  })

  test("inline buttons and ResourceActionButton hide it too, and an agent's call on that row is refused with why", async () => {
    const office = backoffice({ count: 12 })
    const { unblock, ran } = toggles(office)
    const rows = office.customerService.rows()
    const active = rows.find((row) => row.status === CustomerStatus.active)!
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    const target: ActionTarget<Customer> = { kind: ActionTargetKind.row, row: active }
    render(
      <Layer>
        <ResourceTable resource={office.customers} actions={[unblock]} inlineActions />
        <div data-testid="lone">
          <ResourceActionButton action={unblock} target={target} />
        </div>
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const activeGroup = await screen.findByRole("group", { name: `Acciones de ${active.name}` })
    expect(within(activeGroup).queryByRole("button", { name: "Desbloquear" })).toBeNull()
    const blockedGroup = screen.getByRole("group", { name: `Acciones de ${blocked.name}` })
    expect(within(blockedGroup).getByRole("button", { name: "Desbloquear" })).toBeTruthy()
    expect(screen.getByTestId("lone").childElementCount).toBe(0)
    const ref = refOf("resource-action", "customers.unblock")
    const refused = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: active.id } }] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Esta acción no se aplica a este registro")
    expect(ran).toEqual([])
    const done = await agent.act({ steps: [{ ref, action: "run", args: [{ target: { id: blocked.id } }] }] })
    expect(done.ok).toBe(true)
    expect(ran).toEqual([blocked.id])
  })

  test("a row action carries its form's fields through the table", async () => {
    const office = backoffice({ count: 12 })
    const sent: unknown[] = []
    const note = defineAction<Customer, { body: string; internal?: boolean | undefined }>({
      id: "customers.note",
      label: "Anotar",
      resource: office.customers,
      input: z.object({ body: z.string().min(1).meta({ title: "Texto" }), internal: z.boolean().optional() }),
      run: (_target, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ResourceTable resource={office.customers} actions={[{ action: note, fields: ["body"] }]} inlineActions />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    const first = (await screen.findAllByRole("button", { name: "Anotar" }))[0]!
    fireEvent.click(first)
    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).queryByRole("switch")).toBeNull()
    fireEvent.input(within(dialog).getByRole("textbox", { name: /Texto/u }), { target: { value: "Llamar" } })
    fireEvent.click(within(dialog).getByRole("button", { name: "Anotar" }))
    await waitFor(() => expect(sent).toEqual([{ body: "Llamar" }]))
  })

  test("a field's hidden sees the row the form acts on", async () => {
    const office = backoffice({ count: 12 })
    const note = defineAction<Customer, { body: string; internal?: boolean | undefined }>({
      id: "customers.note",
      label: "Anotar",
      resource: office.customers,
      input: z.object({ body: z.string().min(1).meta({ title: "Texto" }), internal: z.boolean().optional() }),
      fields: { internal: { hidden: (_values, { row }) => row?.status === CustomerStatus.blocked } },
      run: () => Promise.resolve(),
    })
    const rows = office.customerService.rows()
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    const active = rows.find((row) => row.status !== CustomerStatus.blocked)!
    const { rerender } = render(
      <Layer>
        <ActionForm key="blocked" action={note} target={rowTarget(blocked)} defaults={{ body: "", internal: false }} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /Texto/u })
    expect(screen.queryByRole("switch")).toBeNull()
    rerender(
      <Layer>
        <ActionForm key="active" action={note} target={rowTarget(active)} defaults={{ body: "", internal: false }} />
      </Layer>,
    )
    expect(await screen.findByRole("switch")).toBeTruthy()
  })
})

describe("an action's form", () => {
  const office = backoffice({ count: 4 })
  const customer = office.customerService.rows()[0]!
  const target: ActionTarget<Customer> = { kind: ActionTargetKind.row, row: customer }
  const renameInput = z.object({ name: z.string().min(1).meta({ title: "Nombre" }) })

  function rename(options: { visible?: boolean; can?: boolean } = {}, ran: unknown[] = []) {
    return defineAction({
      id: "customers.rename",
      label: "Renombrar",
      resource: office.customers,
      input: renameInput,
      defaults: (row) => ({ name: row?.name }),
      visible: () => options.visible ?? true,
      can: () => options.can ?? { allowed: false, reason: "Solo lectura." },
      run: (_target, input) => {
        ran.push(input)
        return Promise.resolve()
      },
    })
  }

  test("opens with the action's defaults, and the button's own title, values and submit go over them", async () => {
    const ran: unknown[] = []
    render(
      <Layer>
        <ResourceActionButton action={rename({ can: true }, ran)} target={target}>
          Uno
        </ResourceActionButton>
        <ResourceActionButton
          action={rename({ can: true }, ran)}
          target={target}
          defaults={{ name: "Otro" }}
          title="Nuevo nombre"
          description="Se ve en las facturas."
          labels={{ submit: "Guardar" }}
        >
          Dos
        </ResourceActionButton>
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Uno" }))
    const first = await screen.findByRole("dialog", { name: "Renombrar" })
    expect(within(first).getByRole<HTMLInputElement>("textbox", { name: /Nombre/u }).value).toBe(customer.name)
    fireEvent.click(within(first).getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Dos" }))
    const second = await screen.findByRole("dialog", { name: "Nuevo nombre" })
    expect(within(second).getByText("Se ve en las facturas.")).toBeTruthy()
    fireEvent.click(within(second).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(ran).toEqual([{ name: "Otro" }]))
  })

  test("its dialog has no button where the action isn't visible, and one that says why where it's refused", () => {
    render(
      <Layer>
        <div data-testid="hidden">
          <ActionFormDialog action={rename({ visible: false, can: true })} target={target} trigger="Oculta" />
        </div>
        <ActionFormDialog action={rename()} target={target} trigger="Renombrar" />
      </Layer>,
    )
    expect(screen.getByTestId("hidden").childElementCount).toBe(0)
    const button = screen.getByRole("button", { name: "Renombrar" })
    expect(button.getAttribute("aria-disabled")).toBe("true")
    const described = button.getAttribute("aria-describedby")
    expect(described === null ? null : document.getElementById(described)?.textContent).toContain("Solo lectura")
    fireEvent.click(button)
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  test("a field's options loader gets the session and a signal, and a record is chosen by its name", async () => {
    const asked: CallContext[] = []
    const assign = defineAction({
      id: "customers.assign",
      label: "Asignar",
      resource: office.customers,
      input: z.object({ team: z.string(), countryId: z.number() }),
      fields: {
        team: {
          label: "Equipo",
          as: FieldKind.radio,
          options: (context) => {
            asked.push(context)
            return Promise.resolve([{ value: "north", label: "Norte" }])
          },
        },
        countryId: { label: "País", resource: () => office.countries },
      },
      run: () => Promise.resolve(),
    })
    const session = createSession({ user: { id: "ana" }, tenant: "acme", can: () => true })
    render(
      <Layer session={session}>
        <ActionForm action={assign} target={target} />
      </Layer>,
    )
    expect(await screen.findByRole("radio", { name: "Norte" })).toBeTruthy()
    expect(asked).toHaveLength(1)
    expect(asked[0]?.session?.tenant).toBe("acme")
    expect(asked[0]?.signal).toBeInstanceOf(AbortSignal)
    const country = screen.getByRole("combobox", { name: /País/u })
    fireEvent.click(country)
    expect(await screen.findByRole("option", { name: /España/u })).toBeTruthy()
  })
})
