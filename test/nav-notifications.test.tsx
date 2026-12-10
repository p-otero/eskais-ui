import es from "@eskais/app-sdk/locales/es.json"
import {
  ActionScope,
  CursorDirection,
  defineAction,
  defineLocale,
  defineNotificationPreferences,
  defineNotifications,
  memoryNotifications,
  memoryPreferences,
  type Notification,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavNotifications } from "@/components/ui/nav-notifications"
import { NotificationsPage } from "@/components/ui/nav-notifications-page"
import { navNotifications } from "@/components/ui/nav-notifications-primitive"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"
import { queryToast } from "@/lib/test-utils"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"

const agent = createAgent()

afterEach(cleanup)

const NotificationKind = { invoicePaid: "invoicePaid", mention: "mention", digest: "digest" } as const
type NotificationKind = (typeof NotificationKind)[keyof typeof NotificationKind]

const locale = defineLocale("es", {
  base: es,
  messages: {
    notifications: {
      inbox: {
        kinds: {
          invoicePaid: { label: "Facturas pagadas", title: "Factura {invoice} pagada", body: "Ya está cobrada." },
          mention: { label: "Menciones", title: "{actor} te ha mencionado" },
          digest: { label: "Resúmenes" },
        },
      },
    },
  },
})

let clock = Date.UTC(2026, 11, 10, 9, 0)
const at = () => {
  clock += 60_000
  return new Date(clock).toISOString()
}

async function setup(options: { preferences?: boolean } = {}) {
  const office = backoffice({ count: 6 })
  const page = await office.customerService.list(
    { filter: {}, sort: [], size: 10, position: { page: 1 } },
    { signal: new AbortController().signal },
  )
  const active = page.items.find((row) => row.status === CustomerStatus.active)!
  const remind = defineAction<(typeof page.items)[number]>({
    id: "customers.remind",
    label: "Recordar",
    resource: office.customers,
    scope: [ActionScope.row],
    run: vi.fn(() => Promise.resolve()),
    success: false,
  })
  const rows: Notification<NotificationKind>[] = [
    { id: "n1", kind: NotificationKind.digest, at: at(), title: "Resumen semanal", seenAt: at(), readAt: at() },
    {
      id: "n2",
      kind: NotificationKind.mention,
      at: at(),
      actor: { id: "u2", name: "Lucía" },
      link: { to: "/settings" },
    },
    {
      id: "n3",
      kind: NotificationKind.invoicePaid,
      at: at(),
      values: { invoice: "F-7" },
      link: { resource: "customers", id: active.id },
    },
  ]
  const backend = memoryNotifications<NotificationKind>({ rows })
  const preferences = options.preferences
    ? defineNotificationPreferences({
        id: "notifications",
        kinds: Object.values(NotificationKind),
        storage: memoryPreferences(),
      })
    : undefined
  const notifications = defineNotifications({
    id: "inbox",
    kinds: {
      [NotificationKind.invoicePaid]: { tone: "success", actions: [office.blockCustomer, remind] },
      [NotificationKind.mention]: {},
      [NotificationKind.digest]: { toast: false },
    },
    backend,
    nav: office.nav,
    resources: [office.customers],
    ...(preferences ? { preferences } : {}),
  })
  return { ...office, backend, notifications, remind, active, preferences }
}

type Office = Awaited<ReturnType<typeof setup>>

function Layer({ office, children }: { office: Office; children: ReactNode }) {
  return (
    <DataLayer client={new QueryClient()} locale={locale} router={office.router} session={office.session}>
      {children}
      <ToastStack />
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("NavNotifications", () => {
  test("the bell counts the unseen, opening it marks them seen, and opening one reads it and goes there", async () => {
    const user = userEvent.setup()
    const office = await setup()
    render(
      <Layer office={office}>
        <NavNotifications notifications={office.notifications} href="/notifications" />
      </Layer>,
    )
    const bell = await screen.findByRole("button", { name: "Notificaciones, 2 nuevas" })
    expect(bell.querySelector('[data-slot="nav-notifications-badge"]')?.textContent).toBe("2")
    await user.click(bell)
    const popover = await screen.findByRole("dialog")
    await waitFor(() => expect(bell.getAttribute("aria-label")).toBe("Notificaciones"))
    expect(office.backend.rows().find((row) => row.id === "n3")?.seenAt).toBeTruthy()
    expect(office.backend.rows().find((row) => row.id === "n3")?.readAt ?? null).toBeNull()
    expect(within(popover).getByText("Resumen semanal")).toBeTruthy()
    expect(within(popover).getAllByText("Sin leer")).toHaveLength(2)
    const mention = within(popover).getByRole("button", { name: "Lucía te ha mencionado" })
    expect(mention.getAttribute("aria-disabled")).toBe("true")
    await user.click(within(popover).getByRole("button", { name: "Factura F-7 pagada" }))
    await waitFor(() => expect(office.router.location().pathname).toBe(`/customers/${String(office.active.id)}`))
    expect(office.backend.rows().find((row) => row.id === "n3")?.readAt).toBeTruthy()
  })

  test("a kind's action runs on the linked record behind its confirm, then the notification is read", async () => {
    const user = userEvent.setup()
    const office = await setup()
    render(
      <Layer office={office}>
        <NavNotifications notifications={office.notifications} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Notificaciones, 2 nuevas" }))
    const popover = await screen.findByRole("dialog")
    await user.click(await within(popover).findByRole("button", { name: "Bloquear" }))
    const confirm = await screen.findByRole("alertdialog")
    expect(confirm.closest("[data-agent-confirm]") ?? confirm.querySelector("[data-agent-confirm]")).toBeTruthy()
    await user.click(within(confirm).getByRole("button", { name: "Bloquear" }))
    await waitFor(async () => {
      const blocked = await office.customerService.get(office.active.id, { signal: new AbortController().signal })
      expect(blocked.status).toBe(CustomerStatus.blocked)
    })
    await waitFor(() => expect(office.backend.rows().find((row) => row.id === "n3")?.readAt).toBeTruthy())
  })

  test("the row menu archives, moves back and snoozes", async () => {
    const user = userEvent.setup()
    const office = await setup()
    render(
      <Layer office={office}>
        <NavNotifications notifications={office.notifications} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Notificaciones, 2 nuevas" }))
    const popover = await screen.findByRole("dialog")
    await user.click(within(popover).getByRole("button", { name: "Más opciones para Resumen semanal" }))
    await user.click(await screen.findByRole("menuitem", { name: "Archivar" }))
    await waitFor(() => expect(within(popover).queryByText("Resumen semanal")).toBeNull())
    expect(office.backend.rows().find((row) => row.id === "n1")?.archivedAt).toBeTruthy()
    await user.click(within(popover).getByRole("tab", { name: "Archivadas" }))
    expect(await within(popover).findByText("Resumen semanal")).toBeTruthy()
    await user.click(within(popover).getByRole("button", { name: "Más opciones para Resumen semanal" }))
    await user.click(await screen.findByRole("menuitem", { name: "Mover a recibidas" }))
    await waitFor(() => expect(office.backend.rows().find((row) => row.id === "n1")?.archivedAt ?? null).toBeNull())
    await user.click(within(popover).getByRole("tab", { name: "Recibidas" }))
    await user.click(await within(popover).findByRole("button", { name: "Más opciones para Lucía te ha mencionado" }))
    await user.click(await screen.findByRole("menuitem", { name: "Posponer" }))
    await user.click(await screen.findByRole("menuitem", { name: "Mañana" }))
    await waitFor(() => expect(within(popover).queryByText("Lucía te ha mencionado")).toBeNull())
    expect(office.backend.rows().find((row) => row.id === "n2")?.snoozedUntil).toBeTruthy()
  })

  test("what arrives toasts in its kind's tone; a kind without toasts doesn't", async () => {
    const office = await setup()
    render(
      <Layer office={office}>
        <NavNotifications notifications={office.notifications} />
      </Layer>,
    )
    await screen.findByRole("button", { name: "Notificaciones, 2 nuevas" })
    act(() =>
      office.backend.push({ id: "n4", kind: NotificationKind.invoicePaid, at: at(), values: { invoice: "F-8" } }),
    )
    await waitFor(() => expect(queryToast("Factura F-8 pagada")).not.toBeNull())
    act(() => office.backend.push({ id: "n5", kind: NotificationKind.digest, at: at(), title: "Otro resumen" }))
    await screen.findByRole("button", { name: "Notificaciones, 4 nuevas" })
    expect(queryToast("Otro resumen")).toBeNull()
  })

  test("agents read the notifications, act on them by title, and learn why one can't", async () => {
    const office = await setup({ preferences: true })
    render(
      <Layer office={office}>
        <NavNotifications notifications={office.notifications} />
      </Layer>,
    )
    await screen.findByRole("button", { name: "Notificaciones, 2 nuevas" })
    const components = agent.snapshot().filter((entry) => !entry.offPage && entry.component !== "more")
    for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const inbox = components.find((entry) => entry.component === "nav-notifications")
    expect(inbox?.label).toBe("Notificaciones")
    expect(inbox?.actions).toEqual(
      expect.arrayContaining(["open", "markRead", "markAllRead", "archive", "snooze", "runAction", "mute"]),
    )
    const ref = refOf("nav-notifications")
    const step = (action: string, ...args: unknown[]) => agent.act({ steps: [{ ref, action, args }] })

    const forbidden = await step("open", "Lucía te ha mencionado")
    expect(parseActionRefusal(forbidden.error)).toMatchObject({ action: "open", kind: "unavailable" })
    expect(forbidden.error?.message).toContain("Solo administración")
    const nowhere = await step("open", "Resumen semanal")
    expect(forbidden.error?.message).not.toBe(nowhere.error?.message)
    expect(nowhere.error?.message).toContain("no lleva a ninguna parte")
    const unknown = await step("archive", "n9")
    expect(unknown.error?.message).toContain('there\'s no notification "n9" on show')
    const destructive = await step("runAction", "Factura F-7 pagada", "customers.block")
    expect(destructive.error?.message).toContain("needs a person")
    const badSnooze = await step("snooze", "n2", "someday")
    expect(parseActionRefusal(badSnooze.error)).toMatchObject({ action: "snooze", kind: "unavailable" })
    const badMute = await step("mute", "nope")
    expect(badMute.error?.message).toContain("no se puede silenciar")

    const reminded = await step("runAction", "n3", "customers.remind")
    expect(reminded.ok, reminded.error?.message).toBe(true)
    expect(office.remind.options.run).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(office.backend.rows().find((row) => row.id === "n3")?.readAt).toBeTruthy())
    const read = await step("markRead", "n3")
    expect(read.ok, read.error?.message).toBe(true)
    const snoozed = await step("snooze", "n2", "tomorrow")
    expect(snoozed.ok, snoozed.error?.message).toBe(true)
    const muted = await step("mute", NotificationKind.mention)
    expect(muted.ok, muted.error?.message).toBe(true)
    expect(office.notifications.isMuted(NotificationKind.mention)).toBe(true)
    const all = await step("markAllRead")
    expect(all.ok, all.error?.message).toBe(true)
  })

  test("renders its agent group on the server", () => {
    checkServer(navNotifications, {}, `<root></root>`)
  })
})

describe("NotificationsPage", () => {
  test("filters unread ones and marks a selection read", async () => {
    const user = userEvent.setup()
    const office = await setup()
    render(
      <Layer office={office}>
        <NotificationsPage notifications={office.notifications} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Notificaciones" })).toBeTruthy()
    await screen.findByText("Resumen semanal")
    await user.click(screen.getByRole("switch", { name: "Sin leer" }))
    await waitFor(() => expect(screen.queryByText("Resumen semanal")).toBeNull())
    await user.click(screen.getByRole("checkbox", { name: "Lucía te ha mencionado" }))
    await user.click(screen.getByRole("checkbox", { name: "Factura F-7 pagada" }))
    const bulk = screen.getByRole("toolbar", { name: "2 seleccionadas" })
    await user.click(within(bulk).getByRole("button", { name: "Marcar como leída" }))
    await waitFor(() => expect(screen.getByText("Estás al día.")).toBeTruthy())
    const read = office.backend.rows().filter((row) => row.readAt !== undefined && row.readAt !== null)
    expect(read.map((row) => row.id).toSorted()).toEqual(["n1", "n2", "n3"])
    const page = await office.backend.service.list(
      {
        filter: { archived: false, read: false },
        sort: [],
        size: 10,
        position: { cursor: null, direction: CursorDirection.forward },
      },
      { signal: new AbortController().signal },
    )
    expect(page.items).toEqual([])
  })
})
