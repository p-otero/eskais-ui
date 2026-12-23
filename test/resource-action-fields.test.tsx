import es from "@eskais/app-sdk/locales/es.json"
import {
  ChoiceControl,
  defineAction,
  defineErrors,
  defineLocale,
  defineResource,
  Hidden,
  memoryRouter,
  memoryService,
  msg,
  ResourceAction,
  TextFormat,
  type CallContext,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { choice, data as dataField, flag, relation, text } from "@/components/ui/fields"
import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"
import { Tone } from "@/lib/tone"

import { axeViolations } from "./axe"
import { backoffice, CustomerStatus } from "./fixtures/backoffice"

const agent = createAgent({ allow: () => true })

afterEach(cleanup)

const spanish = defineLocale("es", {
  base: es,
  messages: {
    members: { activate: "Activar", deactivate: "Desactivar", sure: "¿Activar a {name}?" },
  },
})

function Layer({ children, user, tenant }: { children: ReactNode; user?: unknown; tenant?: string }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer
      client={client}
      router={memoryRouter("/members")}
      locale={spanish}
      errors={defineErrors({ retry: { attempts: 0 } })}
      user={user}
      tenant={tenant}
    >
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

type Invite = { email: string; role: string; password: string }

function inviteAction(sent: Invite[]) {
  return defineAction({
    id: "members.invite",
    label: "Invitar",
    input: {
      email: text({ label: "Correo", required: true, format: TextFormat.email }),
      role: choice(
        () =>
          Promise.resolve([
            { value: "admin", label: "Administración" },
            { value: "member", label: "Miembro" },
          ]),
        { label: "Rol", required: true, control: ChoiceControl.radio },
      ),
      password: text({ label: "Contraseña", required: true, format: TextFormat.password, minLength: 8 }),
      repeat: text({ label: "Repite la contraseña", format: TextFormat.password, transient: true }),
    },
    check: (values) => ({ repeat: values.repeat === values.password ? undefined : msg("issues.mismatch") }),
    run: (input) => {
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
    const note = defineAction({
      id: "tickets.note",
      label: "Nota",
      input: {
        body: text({ label: "Texto", required: true }),
        internal: flag(),
      },
      run: (input) => {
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
  const account = z.object({ id: z.number(), email: z.email() })

  function accounts() {
    const service = memoryService(account, { rows: [] })
    const resource = defineResource("accounts", {
      one: "Cuenta",
      other: "Cuentas",
      service,
      title: (row) => row.email,
      fields: {
        id: dataField(z.number()),
        email: text({ label: "Correo", required: true, format: TextFormat.email }),
        emailAgain: text({ label: "Repite el correo", transient: true }),
      },
      check: (values) => ({ emailAgain: values.emailAgain === values.email ? undefined : msg("issues.mismatch") }),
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
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }))
    await waitFor(() => expect(again.getAttribute("aria-invalid")).toBe("true"))
    expect(service.rows()).toEqual([])
    fireEvent.input(again, { target: { value: "ana@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }))
    await waitFor(() => expect(service.rows()).toHaveLength(1))
    expect(service.rows()[0]).not.toHaveProperty("emailAgain")
    expect(service.rows()[0]?.email).toBe("ana@example.test")
  })
})

function toggles(office: ReturnType<typeof backoffice>) {
  const ran: number[] = []
  const unblock = defineAction(office.customers, {
    id: "customers.unblock",
    label: "Desbloquear",
    can: ({ row }) => row?.status === CustomerStatus.blocked || Hidden,
    run: (row) => {
      ran.push(row.id)
      return Promise.resolve()
    },
  })
  const toggle = defineAction(office.customers, {
    id: "customers.toggle",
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
        <ResourceTable resource={office.customers} rowActions={[unblock, toggle]} bulkActions={[unblock, toggle]} />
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
    render(
      <Layer>
        <ResourceTable
          resource={office.customers}
          rowActions={[unblock, ResourceAction.update, ResourceAction.remove]}
          bulkActions={[unblock]}
          inlineActions
        />
        <div data-testid="lone">
          <ResourceActionButton action={unblock} on={active} />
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
    const note = defineAction(office.customers, {
      id: "customers.note",
      label: "Anotar",
      input: {
        body: text({ label: "Texto", required: true }),
        internal: flag(),
      },
      run: (_row, input) => {
        sent.push(input)
        return Promise.resolve()
      },
    })
    render(
      <Layer>
        <ResourceTable
          resource={office.customers}
          rowActions={[{ action: note, fields: ["body"] }]}
          bulkActions={[{ action: note, fields: ["body"] }]}
          inlineActions
        />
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
    const note = defineAction(office.customers, {
      id: "customers.note",
      label: "Anotar",
      input: {
        body: text({ label: "Texto", required: true }),
        internal: flag(),
      },
      hidden: { internal: (_values, { row }) => row?.status === CustomerStatus.blocked },
      run: () => Promise.resolve(),
    })
    const rows = office.customerService.rows()
    const blocked = rows.find((row) => row.status === CustomerStatus.blocked)!
    const active = rows.find((row) => row.status !== CustomerStatus.blocked)!
    const { rerender } = render(
      <Layer>
        <ActionForm key="blocked" action={note} on={blocked} defaults={{ body: "", internal: false }} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: /Texto/u })
    expect(screen.queryByRole("switch")).toBeNull()
    rerender(
      <Layer>
        <ActionForm key="active" action={note} on={active} defaults={{ body: "", internal: false }} />
      </Layer>,
    )
    expect(await screen.findByRole("switch")).toBeTruthy()
  })
})

describe("an action's form", () => {
  const office = backoffice({ count: 4 })
  const customer = office.customerService.rows()[0]!

  function rename(options: { visible?: boolean; can?: boolean } = {}, ran: unknown[] = []) {
    return defineAction(office.customers, {
      id: "customers.rename",
      label: "Renombrar",
      input: {
        name: text({ label: "Nombre", required: true }),
      },
      defaults: (row) => ({ name: row?.name }),
      can: () => (options.visible === false ? Hidden : (options.can ?? { allowed: false, reason: "Solo lectura." })),
      run: (_row, input) => {
        ran.push(input)
        return Promise.resolve()
      },
    })
  }

  test("opens with the action's defaults, and the button's own title, values and submit go over them", async () => {
    const ran: unknown[] = []
    render(
      <Layer>
        <ResourceActionButton action={rename({ can: true }, ran)} on={customer}>
          Uno
        </ResourceActionButton>
        <ResourceActionButton
          action={rename({ can: true }, ran)}
          on={customer}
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

  test("its dialog names the record it confirms, and its close button is in the app's language", async () => {
    const remove = defineAction(office.customers, {
      id: "customers.erase",
      label: "Borrar",
      input: {
        name: text({ label: "Nombre", required: true }),
      },
      confirm: { tone: Tone.destructive },
      run: () => Promise.resolve(),
    })
    render(
      <Layer>
        <ActionFormDialog action={remove} on={customer} trigger="Borrar" />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Borrar" }))
    const dialog = await screen.findByRole("dialog")
    expect(dialog.querySelector("[data-agent-confirm]")?.getAttribute("data-agent-confirm")).toBe(
      `Borrar: ${office.customers.title(customer)}`,
    )
    expect(within(dialog).getByRole("button", { name: "Cerrar" })).toBeTruthy()
  })

  test("its dialog has no button where the action isn't visible, and one that says why where it's refused", () => {
    render(
      <Layer>
        <div data-testid="hidden">
          <ActionFormDialog action={rename({ visible: false, can: true })} on={customer} trigger="Oculta" />
        </div>
        <ActionFormDialog action={rename()} on={customer} trigger="Renombrar" />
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
    const assign = defineAction(office.customers, {
      id: "customers.assign",
      label: "Asignar",
      input: {
        team: choice(
          (context) => {
            asked.push(context)
            return Promise.resolve([{ value: "north", label: "Norte" }])
          },
          { label: "Equipo", required: true, control: ChoiceControl.radio },
        ),
        countryId: relation(() => office.countries, { label: "País", required: true, show: "name", load: true }),
      },
      run: () => Promise.resolve(),
    })
    render(
      <Layer user={{ id: "ana" }} tenant="acme">
        <ActionForm action={assign} on={customer} />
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
