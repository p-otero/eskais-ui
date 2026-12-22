import {
  createSession,
  defineView,
  defineViewSharing,
  localViews,
  restViews,
  type RouterAdapter,
  type SavedView,
  type Session,
} from "@eskais/app-sdk"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { ViewAudience } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"

import { viewsBackend } from "../packages/app-sdk/test/view/views-backend"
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
    <DataLayer client={client} router={router} user={session?.user} tenant={session?.tenant} locale={spanish}>
      {children}
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

function agentStep(ref: string, action: string, ...args: unknown[]) {
  return act(() => agent.act({ steps: [{ ref, action, args }] }))
}

function setup() {
  const office = backoffice({ count: 3 })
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
  test("saves the state as a view, marks it modified and saves the changes", async () => {
    const user = userEvent.setup({ delay: null })
    const { view, store } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    expect(screen.queryByRole("button", { name: "Guardar vista" })).toBeNull()
    act(() => view.setFilter("status", CustomerStatus.blocked))
    await user.click(screen.getByRole("button", { name: "Guardar vista" }))
    await screen.findByRole("dialog", { name: "Guardar vista" })
    await user.keyboard("{Escape}")
    const trigger = screen.getByRole("button", { name: "Guardar vista" })
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    await user.click(trigger)
    const dialog = await screen.findByRole("dialog", { name: "Guardar vista" })
    await user.type(within(dialog).getByRole("textbox", { name: /Nombre de la vista/u }), "Bloqueados")
    await user.click(within(dialog).getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(view.views.list()).toHaveLength(1))
    expect(view.views.list()[0]?.label).toBe("Bloqueados")
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("combobox", { name: "Vistas de clientes" })),
    )
    expect(screen.queryByText("Modificada")).toBeNull()
    act(() => view.setSearch("ana"))
    expect(await screen.findByText("Modificada")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(screen.queryByText("Modificada")).toBeNull())
    expect((await store.list("customers", { signal: new AbortController().signal }))[0]?.state.search).toBe("ana")
  })

  test("a saved view's menu sets it as the default, renames it and deletes it", async () => {
    const user = userEvent.setup({ delay: null })
    const { view } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    act(() => view.setFilter("status", CustomerStatus.blocked))
    const saved = await act(() => view.views.save("Bloqueados", { signal: new AbortController().signal }))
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
    const confirm = await screen.findByRole("alertdialog", {
      name: "¿Eliminar la vista Bloqueadas?",
    })
    await user.click(within(confirm).getByRole("button", { name: "Eliminar" }))
    await waitFor(() => expect(view.views.list()).toHaveLength(0))
  })

  test("agents get the link of the view now or of a filtered, sorted page, which opens on that state", async () => {
    const { view } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    const list = refOf("resource-view")
    act(() => view.setSearch("ana"))
    const now = await agentStep(list, "link")
    expect(now.steps[0]?.result).toBe(new URL("/customers?q=ana", document.baseURI).href)
    const state = { filter: { status: CustomerStatus.blocked }, sort: { field: "email", direction: "desc" }, page: 2 }
    const filtered = await agentStep(list, "link", state)
    const url = new URL(String(filtered.steps[0]?.result))
    expect(url.pathname + url.search).toBe("/customers?sort=email.desc&page=2&status=blocked")
    const opened = defineView(view.resource, { search: url.search })
    expect(opened.getState()).toMatchObject({
      filter: { status: CustomerStatus.blocked },
      sort: [{ field: "email", direction: "desc" }],
      page: 2,
      search: "",
    })
    const unknown = await agentStep(list, "link", { filter: { colour: "red" } })
    expect(parseActionRefusal(unknown.error)).toMatchObject({ action: "link", kind: "unavailable" })
    expect(unknown.error?.message).toContain("no hay ningún filtro «colour»")
  })

  test("agents save, update, rename and set the default, refusing presets, and delete only with a person", async () => {
    const { view } = setup()
    await screen.findByRole("table", { name: "Clientes" })
    const list = refOf("resource-view")
    act(() => view.setFilter("status", CustomerStatus.active))
    const saved = await agentStep(list, "saveView", "Activos")
    expect(saved.ok).toBe(true)
    const id = view.views.list()[0]!.id
    act(() => view.setSearch("x"))
    expect((await agentStep(list, "updateView", id)).ok).toBe(true)
    expect(view.views.modified()).toBe(false)
    expect((await agentStep(list, "renameView", id, "Activas")).ok).toBe(true)
    expect(view.views.list()[0]?.label).toBe("Activas")
    expect((await agentStep(list, "setDefaultView", id)).ok).toBe(true)
    expect(view.views.defaultView()?.id).toBe(id)
    const preset = await agentStep(list, "renameView", "es", "X")
    expect(parseActionRefusal(preset.error)).toMatchObject({ action: "renameView", kind: "unavailable" })
    expect(preset.error?.message).toContain("es una de las vistas de la aplicación")
    const nameless = await agentStep(list, "renameView", id, " ")
    expect(nameless.error?.message).toContain("a view needs a name")
    const remover = refOf("resource-view-remove")
    expect((await agentStep(remover, "removeView", id)).ok).toBe(false)
    expect(view.views.list()).toHaveLength(1)
    approve = true
    const unknown = await agentStep(remover, "removeView", "nope")
    expect(unknown.error?.message).toContain("no hay ninguna vista «nope»")
    expect((await agentStep(remover, "removeView", id)).ok).toBe(true)
    expect(view.views.list()).toHaveLength(0)
  })
})

type Member = { id: string; roles: string[]; teams: string[]; permissions: string[] }

const Permission = { viewsShare: "views.share" } as const

const member = (id: string, roles: string[], share = true) =>
  createSession<Member>({
    user: { id, roles, teams: [], permissions: share ? [Permission.viewsShare] : [] },
    tenant: "acme",
  })

function sharedSetup(session: Session, views: readonly SavedView<unknown>[] = []) {
  const office = backoffice({ count: 3 })
  const sharing = defineViewSharing({ canShare: (_view, asking) => asking?.has(Permission.viewsShare) ?? false })
  const backend = viewsBackend(sharing, session, views)
  const view = defineView(office.customers, { store: restViews("/api/views", { fetch: backend.fetch }), sharing })
  render(
    <Layer router={office.router} session={session}>
      <ResourceTable resource={office.customers} view={view} savedViews />
    </Layer>,
  )
  return { view, backend }
}

const salesView = {
  id: "big",
  label: "Big deals",
  resource: "customers",
  state: { search: "big" },
  owner: "ana",
  audience: [{ kind: ViewAudience.role, id: "sales" }],
}

describe("shared views", () => {
  test("the owner shares a view with a role from its menu, and the bar says with whom", async () => {
    const user = userEvent.setup({ delay: null })
    const ana = member("ana", ["sales"])
    const { view } = sharedSetup(ana)
    await screen.findByRole("table", { name: "Clientes" })
    const saved = await act(() => view.views.save("Mine", { session: ana }))
    expect(saved.owner).toBe("ana")
    await user.click(screen.getByRole("button", { name: "Opciones de la vista Mine" }))
    await user.click(await screen.findByRole("menuitem", { name: "Compartir" }))
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Quienes tienen el rol sales" }))
    await waitFor(() => expect(view.views.list()[0]?.audience).toEqual([{ kind: ViewAudience.role, id: "sales" }]))
    expect(await screen.findByText("Compartida con Quienes tienen el rol sales")).toBeTruthy()
  })

  test("a colleague sees a view shared with their role, and can't rename, share or delete it", async () => {
    const user = userEvent.setup({ delay: null })
    const luis = member("luis", ["sales"])
    const { view, backend } = sharedSetup(luis, [salesView])
    await screen.findByRole("table", { name: "Clientes" })
    await act(() => view.views.load({ session: luis }))
    act(() => {
      view.views.apply("big")
    })
    expect(await screen.findByText("Compartida con Quienes tienen el rol sales")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Opciones de la vista Big deals" }))
    const rename = await screen.findByRole("menuitem", { name: "Cambiar nombre" })
    expect(rename.getAttribute("aria-disabled")).toBe("true")
    expect(screen.getByRole("menuitem", { name: "Eliminar" }).getAttribute("aria-disabled")).toBe("true")
    await user.keyboard("{Escape}")

    const list = refOf("resource-view")
    const shared = await agentStep(list, "shareView", "big", [])
    expect(parseActionRefusal(shared.error)).toMatchObject({ action: "shareView", kind: "unavailable" })
    expect(shared.error?.message).toContain("Big deals")
    approve = true
    const remover = refOf("resource-view-remove")
    const removed = await agentStep(remover, "removeView", "big")
    expect(parseActionRefusal(removed.error)).toMatchObject({ action: "removeView", kind: "unavailable" })
    expect(view.views.list()).toHaveLength(1)
    expect(backend.view("big")).toMatchObject({ label: "Big deals" })
  })

  test("agents share a view with a group by name and fail with why outside the person's groups", async () => {
    const ana = member("ana", ["sales"])
    const { view } = sharedSetup(ana)
    await screen.findByRole("table", { name: "Clientes" })
    const saved = await act(() => view.views.save("Mine", { session: ana }))
    const list = refOf("resource-view")
    const outside = await agentStep(list, "shareView", saved.id, "support")
    expect(parseActionRefusal(outside.error)).toMatchObject({ action: "shareView", kind: "unavailable" })
    expect(outside.error?.message).toContain("support")
    expect(view.views.list()[0]?.audience).toBeUndefined()
    expect((await agentStep(list, "shareView", saved.id, ["sales"])).ok).toBe(true)
    expect(view.views.list()[0]?.audience).toEqual([{ kind: ViewAudience.role, id: "sales" }])
    const remover = refOf("resource-view-remove")
    expect((await agentStep(remover, "removeView", saved.id)).ok).toBe(false)
    expect(view.views.list()).toHaveLength(1)
    approve = true
    expect((await agentStep(remover, "removeView", saved.id)).ok).toBe(true)
    expect(view.views.list()).toHaveLength(0)
  })

  test("someone who may not share gets why from the agent", async () => {
    const ivo = member("ivo", ["sales"], false)
    const { view } = sharedSetup(ivo)
    await screen.findByRole("table", { name: "Clientes" })
    const saved = await act(() => view.views.save("Mine", { session: ivo }))
    const refused = await agentStep(refOf("resource-view"), "shareView", saved.id, "sales")
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "shareView", kind: "unavailable" })
    expect(view.views.list()[0]?.audience).toBeUndefined()
  })
})
