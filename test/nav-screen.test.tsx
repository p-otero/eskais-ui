import { defineNav, defineResource, memoryRouter, navItem, type RouterAdapter } from "@eskais/app-sdk"
import { DataLayer, useRoutedNav } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, renderHook, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { NavScreen } from "@/components/ui/nav-screen"

import { backoffice } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

function Layer({ children, router }: { children: ReactNode; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={spanish}>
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
    const { columns: _columns, ...countryOptions } = office.countries.options
    const custom = defineResource<{ id: number; code: string; name: string }>()({
      ...countryOptions,
      key: "places",
      routes: { detail: ({ id }: { id: unknown }) => <h1>Lugar {String(id)}</h1> },
    })
    const nav = defineNav({ items: [navItem(custom)] })
    render(
      <Layer router={memoryRouter("/places/34")}>
        <NavScreen nav={nav} />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Lugar 34")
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
