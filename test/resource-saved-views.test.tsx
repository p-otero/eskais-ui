import {
  dataLabelsEs,
  defineView,
  localViews,
  memoryPreferences,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeEach(() => {
  approve = false
})
afterEach(cleanup)

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} session={session} labels={dataLabelsEs} locale="es">
      {children}
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

function setup() {
  const office = backoffice()
  const store = localViews(memoryPreferences())
  const view = defineView(office.customers, {
    store,
    presets: [{ id: "es", label: "España", state: { filter: { countryId: 34 } } }],
  })
  render(
    <Layer router={office.router} session={office.session}>
      <ResourceTable resource={office.customers} view={view} />
    </Layer>,
  )
  return { office, store, view }
}

describe("saved views", () => {
  test("saves the state as a view, marks it modified, saves changes, renames and deletes it", async () => {
    const user = userEvent.setup()
    const { view, store } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    view.setFilter("status", CustomerStatus.blocked)
    await user.click(screen.getByRole("button", { name: "Guardar vista" }))
    const dialog = await screen.findByRole("dialog", { name: "Guardar vista" })
    await user.type(within(dialog).getByRole("textbox", { name: /Nombre de la vista/u }), "Bloqueados")
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(view.views.list()).toHaveLength(1))
    const saved = view.views.list()[0]!
    expect(screen.queryByText("Modificada")).toBeNull()
    view.setSearch("ana")
    expect(await screen.findByText("Modificada")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByText("Modificada")).toBeNull())
    expect((await store.list("customers", { signal: new AbortController().signal }))[0]?.state.search).toBe("ana")
    await user.click(screen.getByRole("button", { name: "Opciones de la vista Bloqueados" }))
    await user.click(await screen.findByRole("menuitem", { name: "Usar por defecto" }))
    await waitFor(() => expect(view.views.defaultView()?.id).toBe(saved.id))
    await user.click(screen.getByRole("button", { name: "Opciones de la vista Bloqueados" }))
    await user.click(await screen.findByRole("menuitem", { name: "Cambiar nombre" }))
    const rename = await screen.findByRole("dialog", { name: "Cambiar nombre" })
    const name = within(rename).getByRole("textbox", { name: /Nombre de la vista/u })
    expect((name as HTMLInputElement).value).toBe("Bloqueados")
    await user.clear(name)
    await user.type(name, "Bloqueadas")
    await user.click(within(rename).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(view.views.list()[0]?.label).toBe("Bloqueadas"))
    await user.click(screen.getByRole("button", { name: "Opciones de la vista Bloqueadas" }))
    await user.click(await screen.findByRole("menuitem", { name: "Eliminar" }))
    const confirm = await screen.findByRole("alertdialog", { name: "¿Eliminar la vista Bloqueadas?" })
    await user.click(within(confirm).getByRole("button", { name: "Eliminar" }))
    await waitFor(() => expect(view.views.list()).toHaveLength(0))
  })

  test("agents save, update, rename and set the default, refusing presets, and delete only with a person", async () => {
    const { view } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    const list = refOf("resource-view")
    view.setFilter("status", CustomerStatus.active)
    const saved = await agent.act({ steps: [{ ref: list, action: "saveView", args: ["Activos"] }] })
    expect(saved.ok).toBe(true)
    const id = view.views.list()[0]!.id
    view.setSearch("x")
    expect((await agent.act({ steps: [{ ref: list, action: "updateView", args: [id] }] })).ok).toBe(true)
    expect(view.views.modified()).toBe(false)
    expect((await agent.act({ steps: [{ ref: list, action: "renameView", args: [id, "Activas"] }] })).ok).toBe(true)
    expect(view.views.list()[0]?.label).toBe("Activas")
    expect((await agent.act({ steps: [{ ref: list, action: "setDefaultView", args: [id] }] })).ok).toBe(true)
    expect(view.views.defaultView()?.id).toBe(id)
    const preset = await agent.act({ steps: [{ ref: list, action: "renameView", args: ["es", "X"] }] })
    expect(parseActionRefusal(preset.error)).toMatchObject({ action: "renameView", kind: "unavailable" })
    expect(preset.error?.message).toContain("is a preset from the code")
    const nameless = await agent.act({ steps: [{ ref: list, action: "renameView", args: [id, " "] }] })
    expect(nameless.error?.message).toContain("a view needs a name")
    const remover = refOf("resource-view-remove")
    expect((await agent.act({ steps: [{ ref: remover, action: "removeView", args: [id] }] })).ok).toBe(false)
    expect(view.views.list()).toHaveLength(1)
    approve = true
    const unknown = await agent.act({ steps: [{ ref: remover, action: "removeView", args: ["nope"] }] })
    expect(unknown.error?.message).toContain('no view named "nope"')
    expect((await agent.act({ steps: [{ ref: remover, action: "removeView", args: [id] }] })).ok).toBe(true)
    expect(view.views.list()).toHaveLength(0)
  })
})
