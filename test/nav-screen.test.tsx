import { defineNav, defineResource, memoryRouter, navItem, type RouterAdapter } from "@eskais/app-sdk"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, renderHook, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavScreen } from "@/components/ui/nav-screen"

import { backoffice, Permission } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const writer = { name: "Ana", permissions: [Permission.customersWrite] }

function Layer({ children, router }: { children: ReactNode; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={writer} locale={spanish}>
      {children}
    </DataLayer>
  )
}

describe("NavScreen", () => {
  test("shows the screen of the router's path, and follows it", async () => {
    const office = backoffice()
    const router = memoryRouter("/customers")
    const nav = defineNav({ items: office.nav.options.items })
    render(
      <Layer router={router}>
        <NavScreen nav={nav} fallback={<p>Nada</p>} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Clientes" })
    act(() => router.navigate("/customers/new"))
    await screen.findByRole("form", { name: "Nuevo cliente" })
    act(() => router.navigate("/countries"))
    await screen.findByRole("table", { name: "Países" })
    act(() => router.navigate("/nowhere"))
    expect(screen.getByText("Nada")).toBeTruthy()
  })

  test("a record's path renders the resource's own detail component", async () => {
    const office = backoffice()
    const { service, fields } = office.countries
    const custom = defineResource("places", {
      one: "Lugar",
      other: "Lugares",
      service,
      title: (row) => row.name,
      fields,
      routes: { detail: ({ id }) => <h1>Lugar {id}</h1> },
    })
    const nav = defineNav({ items: [navItem(custom)] })
    render(
      <Layer router={memoryRouter("/places/34")}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Lugar 34")
  })

  test("draws the nav item's own screens, each with its record read, and the block's where there's none", async () => {
    const office = backoffice({ count: 2 })
    const row = office.customerService.rows()[0]!
    const router = memoryRouter("/customers")
    const nav = defineNav({
      items: [
        navItem(office.customers, {
          screens: {
            list: ({ resource }) => <h1>Mis {resource.label(2)}</h1>,
            detail: ({ id, row: shown }) => (
              <h1>
                Ficha {id}: {shown.name}
              </h1>
            ),
          },
        }),
      ],
    })
    render(
      <Layer router={router}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Mis Clientes")
    act(() => router.navigate(`/customers/${String(row.id)}`))
    expect(await screen.findByRole("heading", { name: `Ficha ${String(row.id)}: ${row.name}` })).toBeTruthy()
    act(() => router.navigate("/customers/9999"))
    expect(await screen.findByText("Este cliente no existe.")).toBeTruthy()
    act(() => router.navigate(`/customers/${String(row.id)}/edit`))
    expect(await screen.findByRole("form", { name: `Editar ${row.name}` })).toBeTruthy()
  })

  test("an own edit screen never mounts for a record the session may not change, and says why", async () => {
    const office = backoffice({ count: 1 })
    const { service, fields } = office.customers
    const locked = defineResource("locked", {
      one: "Cliente",
      other: "Clientes",
      service,
      title: (row) => row.name,
      fields,
      can: { update: ({ row }) => (row !== undefined ? { allowed: false, reason: "Está cerrado." } : true) },
    })
    const Edit = vi.fn(() => null)
    const nav = defineNav({ items: [navItem(locked, { screens: { edit: Edit } })] })
    render(
      <Layer router={memoryRouter(`/locked/${String(office.customerService.rows()[0]!.id)}/edit`)}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect(await screen.findByText("Está cerrado.")).toBeTruthy()
    expect(Edit).not.toHaveBeenCalled()
  })

  test("shows the pages that belong to no resource, under their own permission", async () => {
    const office = backoffice({ count: 1 })
    const router = memoryRouter("/today")
    const nav = defineNav({
      items: [
        { id: "today", label: "Hoy", to: "/today", screen: ({ item }) => <h1>Página {item.id}</h1> },
        {
          id: "queue",
          label: "Cola",
          to: "/customers/queue",
          can: () => ({ allowed: false, reason: "Solo supervisión." }),
          screen: () => <h1>Cola</h1>,
        },
        navItem(office.customers),
      ],
    })
    render(
      <Layer router={router}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Página today")
    act(() => router.navigate("/customers/queue"))
    expect(await screen.findByText("Solo supervisión.")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "Cola" })).toBeNull()
    act(() => router.navigate("/today/late"))
    expect(await screen.findByText(spanish.t("notFoundPage"))).toBeTruthy()
  })
})

describe("useRoutedNav", () => {
  test("binds a manifest without a router to the DataLayer's", () => {
    const office = backoffice()
    const router = memoryRouter("/countries")
    const nav = defineNav({ items: office.nav.options.items })
    const { result } = renderHook(() => useRoutedNav(nav), {
      wrapper: ({ children }) => <Layer router={router}>{children}</Layer>,
    })
    expect(result.current.router).toBe(router)
    expect(result.current.current()?.id).toBe("countries")
    const same = renderHook(() => useRoutedNav(office.nav), {
      wrapper: ({ children }) => <Layer router={office.router}>{children}</Layer>,
    })
    expect(same.result.current).toBe(office.nav)
  })
})
