import {
  defineAction,
  defineNav,
  memoryRouter,
  navItem,
  type RouterAdapter,
  type Session,
  type Shortcut,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavCommand } from "@/components/ui/nav-command"
import { NavDialogs } from "@/components/ui/nav-dialogs"
import { NavShell } from "@/components/ui/nav-shell"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourcePage } from "@/components/ui/resource-page"
import { Input } from "@/components/ui/input"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={session?.user} locale={spanish}>
      {children}
    </DataLayer>
  )
}

describe("App SDK shortcuts", () => {
  test("a page's sequence navigates, never while typing in a field, and the palette shows it", async () => {
    const user = userEvent.setup({ delay: null })
    const office = backoffice({ path: "/countries" })
    render(
      <Layer router={office.router} session={office.session}>
        <NavShell nav={office.nav}>
          <Input aria-label="Notas" />
        </NavShell>
      </Layer>,
    )
    await user.click(screen.getByRole("textbox", { name: "Notas" }))
    await user.keyboard("gc")
    expect(office.router.location().pathname).toBe("/countries")
    await user.click(document.body)
    await user.keyboard("gc")
    await waitFor(() => expect(office.router.location().pathname).toBe("/customers"))
    await user.keyboard("{Control>}k{/Control}")
    const palette = await screen.findByRole("dialog")
    const page = within(palette).getByRole("option", { name: /Clientes/u })
    expect(page.querySelector('[data-slot="shortcut-hint"]')?.textContent?.toLowerCase()).toContain("g")
  })

  test("two owners of one shortcut are reported in development", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const office = backoffice()
    const router = memoryRouter("/")
    const nav = defineNav({
      router,
      items: [
        navItem(office.customers, { shortcut: "g x" }),
        navItem(office.countries, { shortcut: String("G X") as Shortcut }),
      ],
    })
    render(
      <Layer router={router}>
        <NavCommand nav={nav} trigger="Buscar" />
      </Layer>,
    )
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Shortcut "g x" is taken by "customers" and "countries".'))
    warn.mockRestore()
  })

  test("an action's shortcut opens its confirmation on the record and shows in its button", async () => {
    const user = userEvent.setup({ delay: null })
    const office = backoffice({ count: 3 })
    const active = office.customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const archive = defineAction(office.customers, {
      id: "customers.archive",
      label: "Archivar",
      shortcut: "a",
      confirm: { title: "¿Archivar?" },
      run: () => Promise.resolve(),
    })
    render(
      <Layer router={office.router} session={office.session}>
        <ResourceDetail resource={office.customers} id={active.id} actions={[archive]} />
        <NavDialogs />
      </Layer>,
    )
    const button = await screen.findByRole("button", { name: /Archivar/u })
    expect(button.querySelector('[data-slot="shortcut-hint"]')).toBeTruthy()
    await user.keyboard("a")
    expect(await screen.findByRole("alertdialog", { name: "¿Archivar?" })).toBeTruthy()
  })

  test("a resource's create shortcut opens a new record on its page", async () => {
    const user = userEvent.setup({ delay: null })
    const office = backoffice({ count: 3 })
    const customers = { ...office.customers, shortcuts: { create: "n" } } as const
    render(
      <Layer router={memoryRouter("/customers")} session={office.session}>
        <ResourcePage resource={customers} />
      </Layer>,
    )
    await screen.findByRole("heading", { name: "Clientes" })
    await act(() => user.keyboard("n"))
    expect(await screen.findByRole("form", { name: "Nuevo cliente" })).toBeTruthy()
  })
})
