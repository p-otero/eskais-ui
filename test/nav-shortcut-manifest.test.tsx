import { DecisionKind, defineLocale, defineNav, defineShortcuts, memoryRouter, navItem } from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { Input } from "@/components/ui/input"
import { NavCommand } from "@/components/ui/nav-command"
import { ShortcutsDialog } from "@/components/ui/shortcuts-dialog"

import { backoffice } from "./fixtures/backoffice"

afterEach(cleanup)

const locale = defineLocale("es", { base: es })

function Layer({ children, router }: { children: ReactNode; router: ReturnType<typeof memoryRouter> }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={locale}>
      {children}
    </DataLayer>
  )
}

function manifest() {
  const office = backoffice()
  const router = memoryRouter("/")
  let busy = false
  const nav = defineNav({
    router,
    items: [navItem(office.customers, { shortcut: "g c" })],
    shortcuts: defineShortcuts([
      {
        id: "customers.new",
        keys: "n",
        label: "Nuevo cliente",
        group: "Clientes",
        run: ({ router: on }) => on?.navigate("/customers/new"),
      },
      {
        id: "customers.export",
        keys: "e",
        label: "Exportar clientes",
        group: "Clientes",
        can: () => (busy ? { allowed: false, reason: "Ya se está exportando." } : true),
        run: ({ router: on }) => on?.navigate("/customers?export=1"),
      },
    ]),
  })
  return { nav, router, setBusy: (next: boolean) => (busy = next) }
}

describe("defineShortcuts in the nav blocks", () => {
  test("one manifest drives the keys, ShortcutsDialog's groups and the palette's commands", async () => {
    const user = userEvent.setup({ delay: null })
    const { nav, router } = manifest()
    render(
      <Layer router={router}>
        <NavCommand nav={nav} trigger="Buscar" shortcut="mod+k" />
        <ShortcutsDialog labels={{ title: "Atajos", global: "General", open: "Ver atajos" }} />
        <Input aria-label="Notas" />
      </Layer>,
    )
    await user.click(screen.getByRole("textbox", { name: "Notas" }))
    await user.keyboard("n")
    expect(router.location().pathname).toBe("/")
    await user.click(document.body)
    await user.keyboard("n")
    await waitFor(() => expect(router.location().pathname).toBe("/customers/new"))

    await user.keyboard("?")
    const help = await screen.findByRole("dialog", { name: "Atajos" })
    const group = within(help).getByRole("region", { name: "Clientes" })
    expect(within(group).getByText("Nuevo cliente")).toBeTruthy()
    expect(within(help).getByRole("region", { name: "Ir a" })).toBeTruthy()
    await user.keyboard("{Escape}")
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Atajos" })).toBeNull())

    await user.click(screen.getByRole("button", { name: /Buscar/u }))
    const palette = await screen.findByRole("dialog")
    await user.click(within(palette).getByRole("option", { name: /Exportar clientes/u }))
    await waitFor(() => expect(router.location().search).toBe("?export=1"))
  })

  test("a shortcut its `when` refuses lets the key through and leaves the palette", async () => {
    const user = userEvent.setup({ delay: null })
    const { nav, router, setBusy } = manifest()
    setBusy(true)
    render(
      <Layer router={router}>
        <NavCommand nav={nav} trigger="Buscar" />
      </Layer>,
    )
    await user.keyboard("e")
    expect(router.location().search).toBe("")
    expect(nav.shortcuts().run("customers.export")).toMatchObject({
      kind: DecisionKind.denied,
      reason: "Ya se está exportando.",
    })
    await user.click(screen.getByRole("button", { name: /Buscar/u }))
    const palette = await screen.findByRole("dialog")
    expect(within(palette).queryByRole("option", { name: /Exportar clientes/u })).toBeNull()
    expect(within(palette).getByRole("option", { name: /Nuevo cliente/u })).toBeTruthy()
  })
})
