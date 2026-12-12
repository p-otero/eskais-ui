import {
  dataLabelsEs,
  defineAction,
  defineCommand,
  defineSearch,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { AppCommandPalette } from "@/components/ui/app-command-palette"
import { parseActionRefusal } from "@/lib/action-refusal"

import { backoffice } from "./fixtures/backoffice"

const agent = createAgent()
const approving = createAgent({ allow: () => true })
const denying = createAgent({ allow: () => false })

afterEach(cleanup)

function Layer({ children, router, session }: { children: ReactNode; router?: RouterAdapter; session?: Session }) {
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
  const office = backoffice({ count: 12 })
  const archived = vi.fn()
  const purged = vi.fn()
  const commands = [
    defineCommand({ id: "tasks.archive", label: "Archivar hechas", group: "Tareas", run: archived }),
    defineCommand({
      id: "cache.purge",
      label: "Vaciar la caché",
      destructive: true,
      confirm: { title: "¿Vaciar la caché?", description: "Las páginas tardarán más la primera vez." },
      run: purged,
    }),
    defineCommand({
      id: "billing.open",
      label: "Facturación",
      when: () => ({ allowed: false, reason: "Solo administración." }),
      run: vi.fn(),
    }),
  ]
  const reindex = defineAction({
    id: "customers.reindex",
    label: "Reindexar",
    can: () => ({ allowed: false, reason: "Solo mantenimiento." }),
    run: () => Promise.resolve(),
  })
  const search = defineSearch({ resources: [office.customers, office.countries], debounce: 10 })
  render(
    <Layer router={office.router} session={office.session}>
      <AppCommandPalette nav={office.nav} actions={[reindex]} commands={commands} search={search} trigger="Buscar" />
    </Layer>,
  )
  return { ...office, archived, purged }
}

describe("AppCommandPalette", () => {
  test("lists pages, commands and actions, off with why when the session can't run them", async () => {
    setup()
    fireEvent.click(screen.getByRole("button", { name: /Buscar/u }))
    const palette = await screen.findByRole("dialog", { name: "Buscar" })
    expect(within(palette).getByRole("combobox", { name: "Buscar" })).toBeTruthy()
    expect(within(palette).getByRole("option", { name: "Clientes" })).toBeTruthy()
    const billing = within(palette).getByRole("option", { name: /Facturación/u })
    expect(billing.getAttribute("aria-disabled")).toBe("true")
    expect(billing.textContent).toContain("Solo administración.")
    const reindex = within(palette).getByRole("option", { name: /Reindexar/u })
    expect(reindex.getAttribute("aria-disabled")).toBe("true")
    expect(
      within(palette)
        .getByRole("option", { name: /Vaciar la caché/u })
        .getAttribute("data-agent-confirm"),
    ).toBe("Vaciar la caché")
    expect(within(palette).getByRole("group", { name: "Tareas" })).toBeTruthy()
  })

  test("finds records as you type, and opens the one chosen", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = setup()
    const target = office.customerService.rows()[2]!
    await user.click(screen.getByRole("button", { name: /Buscar/u }))
    const palette = await screen.findByRole("dialog", { name: "Buscar" })
    await user.type(within(palette).getByRole("combobox"), target.name)
    const hit = await within(palette).findByRole("option", { name: new RegExp(target.name, "u") })
    expect(within(palette).getByRole("group", { name: "Clientes" })).toBeTruthy()
    await user.click(hit)
    expect(office.router.location().pathname).toBe(`/customers/${String(target.id)}`)
  })

  test("runs a command at once, and asks before a destructive one", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = setup()
    await user.click(screen.getByRole("button", { name: /Buscar/u }))
    await user.click(await screen.findByRole("option", { name: /Archivar hechas/u }))
    expect(office.archived).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole("button", { name: /Buscar/u }))
    await user.click(await screen.findByRole("option", { name: /Vaciar la caché/u }))
    const confirm = await screen.findByRole("alertdialog", { name: "¿Vaciar la caché?" })
    expect(office.purged).not.toHaveBeenCalled()
    await user.click(within(confirm).getByRole("button", { name: "Vaciar la caché" }))
    await waitFor(() => expect(office.purged).toHaveBeenCalledTimes(1))
  })

  test("agents search and run, refused with why; destructive commands wait for a person's approval", async () => {
    const office = setup()
    const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component.startsWith("app-command"))
    expect(components.map((entry) => [entry.component, entry.label])).toEqual([
      ["app-command", "Paleta de comandos"],
      ["app-command-confirm", "Comandos que necesitan aprobación"],
    ])
    const ref = refOf("app-command")
    const found = await agent.act({ steps: [{ ref, action: "search", args: ["España"] }] })
    expect(found.ok, found.error?.message).toBe(true)
    await waitFor(() => {
      const items = agent.snapshot().find((entry) => entry.component === "app-command")?.items ?? []
      expect(items).toEqual(expect.arrayContaining([expect.objectContaining({ label: "España" })]))
    })
    const refused = await agent.act({ steps: [{ ref, action: "run", args: ["app:command:billing.open"] }] })
    expect(parseActionRefusal(refused.error)).toMatchObject({ kind: "unavailable" })
    expect(refused.error?.message).toContain("Solo administración")
    const needs = await agent.act({ steps: [{ ref, action: "run", args: ["app:command:cache.purge"] }] })
    expect(needs.error?.message).toContain("needs a person's approval")
    const ran = await agent.act({ steps: [{ ref, action: "run", args: ["app:command:tasks.archive"] }] })
    expect(ran.ok, ran.error?.message).toBe(true)
    expect(office.archived).toHaveBeenCalledTimes(1)
    const opened = await agent.act({ steps: [{ ref, action: "run", args: ["nav:page:countries"] }] })
    expect(opened.ok, opened.error?.message).toBe(true)
    expect(office.router.location().pathname).toBe("/countries")
    const confirmRef = refOf("app-command-confirm")
    const denied = await denying.act({ steps: [{ ref: confirmRef, action: "run", args: ["app:command:cache.purge"] }] })
    expect(denied.ok).toBe(false)
    expect(office.purged).not.toHaveBeenCalled()
    const approved = await approving.act({
      steps: [{ ref: confirmRef, action: "run", args: ["app:command:cache.purge"] }],
    })
    expect(approved.ok, approved.error?.message).toBe(true)
    await act(() => Promise.resolve())
    expect(office.purged).toHaveBeenCalledTimes(1)
  })

  test("⌘K opens it", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    setup()
    await user.keyboard("{Control>}k{/Control}")
    expect(await screen.findByRole("dialog", { name: "Buscar" })).toBeTruthy()
  })
})
