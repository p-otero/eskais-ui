import { defineAction, defineNav, navItem, type RouterAdapter, type Session } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { Button } from "@/components/ui/button"
import { NavBreadcrumb } from "@/components/ui/nav-breadcrumb"
import { NavCommand } from "@/components/ui/nav-command"
import { NavShell } from "@/components/ui/nav-shell"
import { ResourceList } from "@/components/ui/resource-list"
import { resourceRoutes, tanstackRoutes } from "@/components/ui/resource-routes"
import { parseActionRefusal } from "@/lib/action-refusal"

import { backoffice } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Layer({ children, router, session }: { children: ReactNode; router?: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={session?.user} locale={spanish}>
      {children}
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("NavShell", () => {
  test("the sidebar lists what the session may see, marks the current page and sets the title", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <NavShell nav={office.nav} brand="Backoffice">
          <NavBreadcrumb nav={office.nav} />
        </NavShell>
      </Layer>,
    )
    const sidebar = screen.getAllByRole("navigation", { name: "Main" })[0]!
    expect(within(sidebar).getByRole("link", { name: "Clientes" }).getAttribute("aria-current")).toBe("page")
    expect(within(sidebar).getByRole("link", { name: "Países" })).toBeTruthy()
    expect(within(sidebar).queryByRole("link", { name: "Ajustes" })).toBeNull()
    await waitFor(() => expect(document.title).toBe("Clientes"))
  })

  test("an item's shortLabel shows in the bottom bar, and the sidebar keeps its label", async () => {
    const office = backoffice()
    const nav = defineNav({
      router: office.router,
      items: [navItem(office.customers, { shortLabel: () => "Clien", mobile: true })],
    })
    const shell = (
      <Layer router={office.router} session={office.session}>
        <NavShell nav={nav} />
      </Layer>
    )
    const wide = render(shell)
    const sidebar = screen.getAllByRole("navigation", { name: "Main" })[0]!
    expect(within(sidebar).getByRole("link", { name: "Clientes" }).textContent).toBe("Clientes")
    wide.unmount()

    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    render(shell)
    const bar = screen.getByRole("navigation", { name: "Bottom bar" })
    const link = within(bar).getByRole("link", { name: "Clientes" })
    expect(link.querySelector("[data-slot='mobile-nav-label']")?.textContent).toBe("Clien")
  })

  test("a collapsible group folds, remembers it, and opens again for its current page", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <NavShell nav={office.nav} />
      </Layer>,
    )
    const sidebar = screen.getAllByRole("navigation", { name: "Main" })[0]!
    const trigger = within(sidebar).getByRole("button", { name: "Datos maestros" })
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(trigger)
    await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("false"))
    expect(office.nav.isCollapsed("reference")).toBe(true)
    act(() => office.router.navigate("/countries"))
    await waitFor(() => expect(trigger.getAttribute("aria-expanded")).toBe("true"))
    expect(office.nav.isCollapsed("reference")).toBe(false)
  })

  test("agents navigate by id, and an unknown or forbidden page fails with why", async () => {
    const office = backoffice()
    render(
      <Layer router={office.router} session={office.session}>
        <NavShell nav={office.nav} />
      </Layer>,
    )
    const pages = refOf("nav")
    const went = await agent.act({ steps: [{ ref: pages, action: "navigate", args: ["countries"] }] })
    expect(went.ok).toBe(true)
    expect(office.router.location().pathname).toBe("/countries")
    const unknown = await agent.act({ steps: [{ ref: pages, action: "navigate", args: ["x"] }] })
    expect(unknown.error?.message).toContain("navigate no está disponible: no hay ninguna página «x»")
    const forbidden = await agent.act({ steps: [{ ref: pages, action: "navigate", args: ["settings"] }] })
    expect(parseActionRefusal(forbidden.error)).toMatchObject({ action: "navigate", kind: "unavailable" })
    expect(forbidden.error?.message).toContain("Solo administración")
    expect((await agent.act({ steps: [{ ref: pages, action: "pin", args: ["countries"] }] })).ok).toBe(true)
    expect(office.nav.getSnapshot().favorites).toEqual(["countries"])
  })
})

describe("NavCommand", () => {
  test("an agent's run of an action the session can't run fails with why; a person's press runs nothing", async () => {
    const office = backoffice()
    const ran = vi.fn(() => Promise.resolve())
    const reindex = defineAction({
      id: "customers.reindex",
      label: "Reindexar",
      can: () => ({ allowed: false, reason: "Solo administración." }),
      run: ran,
    })
    render(
      <Layer router={office.router} session={office.session}>
        <NavCommand nav={office.nav} actions={[reindex]} trigger="Buscar" />
      </Layer>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Buscar" }))
    const palette = await screen.findByRole("dialog")
    const refused = await agent.act({
      steps: [{ ref: refOf("command"), action: "run", args: ["nav:action:customers.reindex"] }],
    })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("Solo administración.")
    const viaTool = await agent.act({
      steps: [{ ref: refOf("nav-command"), action: "run", args: ["nav:action:customers.reindex"] }],
    })
    expect(parseActionRefusal(viaTool.error)).toMatchObject({ action: "run", kind: "unavailable" })
    expect(viaTool.error?.message).toContain("run no está disponible: Solo administración.")
    fireEvent.click(within(palette).getByRole("option", { name: /Reindexar/u }))
    await act(() => Promise.resolve())
    expect(ran).not.toHaveBeenCalled()
  })
})

describe("ResourceList", () => {
  test("cards from the columns' mobile slots, loading as it scrolls", async () => {
    const office = backoffice({ count: 5 })
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceList resource={office.customers} />
      </Layer>,
    )
    const first = office.customerService.rows().toSorted((a, b) => a.name.localeCompare(b.name, "es"))[0]!
    expect(await screen.findByText(first.name)).toBeTruthy()
    expect(screen.getAllByText(first.email).length).toBeGreaterThan(0)
  })

  test("plain is a read-only list of the records, whose only controls are each item's actions", async () => {
    const office = backoffice({ count: 3 })
    const revoked: string[] = []
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceList
          resource={office.customers}
          plain
          item={(row) => ({
            title: row.name,
            description: row.email,
            actions: (
              <Button
                size="sm"
                variant="outline"
                aria-label={`Revocar ${row.name}`}
                onClick={() => revoked.push(row.name)}
              >
                Revocar
              </Button>
            ),
          })}
        />
      </Layer>,
    )
    const names = office.customerService.rows().map((row) => row.name)
    const list = await screen.findByRole("list", { name: "Clientes" })
    expect(within(list).getAllByRole("listitem")).toHaveLength(3)
    expect(screen.queryByRole("listbox")).toBeNull()
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(
      within(list)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(expect.arrayContaining(names.map((name) => `Revocar ${name}`)))
    expect(within(list).getAllByRole("button")).toHaveLength(3)

    const result = await agent.act({ steps: [{ ref: `Revocar ${names[0]!}`, action: "press" }] })
    expect(result.ok, result.error?.message).toBe(true)
    expect(revoked).toEqual([names[0]])
  })
})

describe("resourceRoutes", () => {
  test("gives TanStack Router real paths for the list, a record and its edit form", async () => {
    const office = backoffice({ count: 3 })
    const row = office.customerService.rows()[0]!
    const rootRoute = createRootRoute({ component: () => <Outlet /> })
    const routeTree = rootRoute.addChildren(resourceRoutes(office.customers, { parent: rootRoute }))
    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/customers"] }) })
    const { tanstackRouter } = await import("@eskais/app-sdk")
    render(
      <Layer router={tanstackRouter(router)} session={office.session}>
        <RouterProvider router={router} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Clientes" })).toBeTruthy()
    await act(() => router.navigate({ to: `/customers/${String(row.id)}` }))
    expect(await screen.findByRole("heading", { name: row.name })).toBeTruthy()
    await act(() => router.navigate({ to: `/customers/${String(row.id)}/edit` }))
    expect(await screen.findByRole("form", { name: `Editar ${row.name}` })).toBeTruthy()
    await act(() => router.navigate({ to: "/customers/new" }))
    expect(await screen.findByRole("form", { name: "Nuevo cliente" })).toBeTruthy()
  })

  test("nav.routes() gives a page of the app's own and a resource's own screen theirs", async () => {
    const office = backoffice({ count: 1 })
    const row = office.customerService.rows()[0]!
    const rootRoute = createRootRoute({ component: () => <Outlet /> })
    const nav = defineNav({
      items: [
        { id: "today", label: "Hoy", to: "/today", screen: () => <h1>Hoy</h1> },
        {
          id: "private",
          label: "Privado",
          to: "/private",
          can: () => ({ allowed: false, reason: "Solo administración." }),
          screen: () => <h1>Privado</h1>,
        },
        navItem(office.customers, { screens: { detail: ({ row: shown }) => <h1>Ficha de {shown.name}</h1> } }),
      ],
      routes: tanstackRoutes({ parent: () => rootRoute }),
    })
    const routeTree = rootRoute.addChildren(nav.routes())
    const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/today"] }) })
    const { tanstackRouter } = await import("@eskais/app-sdk")
    render(
      <Layer router={tanstackRouter(router)} session={office.session}>
        <RouterProvider router={router} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Hoy" })).toBeTruthy()
    await act(() => router.navigate({ to: "/private" }))
    expect(await screen.findByText("Solo administración.")).toBeTruthy()
    await act(() => router.navigate({ to: `/customers/${String(row.id)}` }))
    expect(await screen.findByRole("heading", { name: `Ficha de ${row.name}` })).toBeTruthy()
  })
})
