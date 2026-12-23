import { defineLocale, defineValues } from "@eskais/app-sdk"
import { defineNotificationPreferences } from "@eskais/app-sdk/live"
import {
  defineSettings,
  memoryPreferences,
  SettingsScope,
  type PreferencesStore,
  type Settings,
} from "@eskais/app-sdk/settings"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { choice, number, text } from "@/components/ui/fields"
import { notificationMatrixAgent } from "@/components/ui/nav-notification-matrix-primitive"
import { NavSettings } from "@/components/ui/nav-settings"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()

const Density = { comfortable: "comfortable", compact: "compact" } as const

const defaults = { density: Density.comfortable, pageSize: 25, email: "" }

const locale = defineLocale("es", {
  base: es,
  messages: {
    settings: {
      preferences: {
        title: "Preferencias",
        fields: { density: "Densidad", pageSize: "Filas por página", email: "Correo de avisos" },
        values: { density: { comfortable: "Cómoda", compact: "Compacta" } },
      },
    },
  },
})

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer locale={locale}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

function settingsIn(storage: PreferencesStore = memoryPreferences(), scope: SettingsScope = SettingsScope.user) {
  return defineSettings({
    id: "preferences",
    label: "Preferencias",
    fields: {
      density: choice(defineValues({ comfortable: "Cómoda", compact: "Compacta" }), {
        label: "Densidad",
        required: true,
      }),
      pageSize: number({ label: "Filas por página", required: true, integer: true, min: 10, max: 100 }),
      email: text({ label: "Correo de avisos", schema: z.email().or(z.literal("")) }),
    },
    defaults,
    storage,
    scope,
    crossTab: false,
  })
}

afterEach(cleanup)

describe("NavSettings", () => {
  test("draws the schema's fields with the catalog's words and saves them", async () => {
    const user = userEvent.setup({ delay: null })
    const storage = memoryPreferences()
    const settings = settingsIn(storage)
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    const form = screen.getByRole("form", { name: "Preferencias" })
    expect(screen.getByRole("radio", { name: "Compacta" })).toBeTruthy()
    expect(screen.getByRole("textbox", { name: "Correo de avisos" })).toBeTruthy()
    expect(await axeViolations(form)).toEqual([])
    await user.click(screen.getByRole("radio", { name: "Compacta" }))
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(storage.get("settings.preferences")).toEqual({ ...defaults, density: Density.compact }))
    expect(settings.getSnapshot().values.density).toBe(Density.compact)
    expect(
      screen.getByRole("button", { name: "Restaurar los valores predeterminados" }).dataset.agentConfirm,
    ).toBeTruthy()
  })

  test("a store that fails rolls the change back and shows the error in the catalog's words", async () => {
    const user = userEvent.setup({ delay: null })
    const failing: PreferencesStore = {
      get: () => undefined,
      set: () => Promise.reject(new TypeError("Failed to fetch")),
    }
    const settings = settingsIn(failing)
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    await user.click(screen.getByRole("radio", { name: "Compacta" }))
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    expect(await screen.findByText(es.errors.network)).toBeTruthy()
    expect(settings.getSnapshot().values.density).toBe(Density.comfortable)
  })

  test("app-wide settings the session may not change are read-only with why", () => {
    const settings = defineSettings({
      id: "preferences",
      label: "Preferencias",
      fields: {
        density: choice(defineValues({ comfortable: "Cómoda", compact: "Compacta" }), {
          label: "Densidad",
          required: true,
        }),
        pageSize: number({ label: "Filas por página", required: true, integer: true, min: 10, max: 100 }),
        email: text({ label: "Correo de avisos", schema: z.email().or(z.literal("")) }),
      },
      defaults,
      storage: memoryPreferences(),
      scope: SettingsScope.app,
      crossTab: false,
      can: () => ({ allowed: false, reason: "Solo administración." }),
    })
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    expect(screen.getByText("Solo administración.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull()
  })

  test("agents read and set the values, and a value the schema rejects fails with why", async () => {
    const settings = settingsIn()
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    const ref = agent.snapshot().find((entry) => entry.component === "settings")?.ref
    expect(ref).toBeTruthy()
    const read = await agent.act({ steps: [{ ref: ref!, action: "values" }] })
    expect(read.ok).toBe(true)
    const set = await agent.act({ steps: [{ ref: ref!, action: "set", args: [{ pageSize: 50 }] }] })
    expect(set.ok, set.error?.message).toBe(true)
    await waitFor(() => expect(settings.getSnapshot().values.pageSize).toBe(50))
    const refused = await agent.act({ steps: [{ ref: ref!, action: "set", args: [{ pageSize: 5000 }] }] })
    expect(refused.ok).toBe(false)
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "set", kind: "unavailable" })
    expect(settings.getSnapshot().values.pageSize).toBe(50)
  })
})

const AlertKind = { orderDue: "orderDue", mention: "mention" } as const
const AlertChannel = { native: "native", sound: "sound" } as const

const alertWords = defineLocale("es", {
  base: es,
  messages: {
    settings: {
      alerts: {
        title: "Avisos",
        fields: { toasts: "Mostrar un aviso", muted: "Silenciadas", native: "Aviso del sistema", sound: "Sonido" },
        values: { orderDue: "Pedido vencido", mention: "Menciones" },
      },
    },
  },
})

function alertPreferences(storage: PreferencesStore = memoryPreferences()) {
  return defineNotificationPreferences({
    id: "alerts",
    kinds: [AlertKind.orderDue, AlertKind.mention],
    channels: [AlertChannel.native, AlertChannel.sound],
    storage,
  })
}

function Alerts({ settings }: { settings: Settings<unknown> }) {
  return (
    <DataLayer locale={alertWords}>
      <NavSettings settings={settings} />
    </DataLayer>
  )
}

const checked = (name: string) => screen.getByRole("checkbox", { name }).getAttribute("aria-checked")

describe("NavSettings with notification preferences", () => {
  test("shows the kinds by channel as a table, with headers and a box named by kind and channel", async () => {
    render(<Alerts settings={alertPreferences()} />)
    const table = await screen.findByRole("table", { name: es.notificationsScreen.kinds })
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent)
    expect(headers).toEqual([es.notificationsScreen.kinds, "Aviso del sistema", "Sonido", "Silenciadas"])
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((header) => header.textContent),
    ).toEqual(["Pedido vencido", "Menciones"])
    const row = within(table).getByRole("row", { name: /Menciones/u })
    expect(
      within(row)
        .getAllByRole("checkbox")
        .map((box) => box.getAttribute("aria-label")),
    ).toEqual(["Menciones — Aviso del sistema", "Menciones — Sonido", "Silenciar Menciones"])
    expect(checked("Pedido vencido — Sonido")).toBe("true")
    expect(checked("Silenciar Pedido vencido")).toBe("false")
    expect(screen.queryByRole("group", { name: "Sonido" })).toBeNull()
    expect(screen.getByRole("switch", { name: "Mostrar un aviso" })).toBeTruthy()
    expect(await axeViolations(screen.getByRole("form", { name: "Avisos" }))).toEqual([])
  })

  test("a press or Space on a box changes that kind in that column, and Save keeps it", async () => {
    const user = userEvent.setup({ delay: null })
    const storage = memoryPreferences()
    render(<Alerts settings={alertPreferences(storage)} />)
    await user.click(await screen.findByRole("checkbox", { name: "Menciones — Sonido" }))
    screen.getByRole("checkbox", { name: "Silenciar Pedido vencido" }).focus()
    await user.keyboard(" ")
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Menciones — Aviso del sistema" }))
    expect(screen.getByRole("row", { name: /Pedido vencido/u }).hasAttribute("data-muted")).toBe(true)
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() =>
      expect(storage.get("settings.alerts")).toEqual({
        toasts: true,
        muted: [AlertKind.orderDue],
        native: [AlertKind.orderDue, AlertKind.mention],
        sound: [AlertKind.orderDue],
      }),
    )
  })

  test("agents set a box by its name or through the matrix, by value or label, and an unknown kind fails with why", async () => {
    const preferences = alertPreferences()
    render(<Alerts settings={preferences} />)
    await screen.findByRole("table")
    const entries = agent.snapshot().filter(isOnPage)
    for (const entry of entries) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const labels = entries.map((entry) => entry.label)
    for (const label of ["Pedido vencido — Sonido", "Menciones — Aviso del sistema", "Silenciar Menciones"])
      expect(labels).toContain(label)
    const matrix = entries.find((entry) => entry.component === "notification-matrix")
    expect(matrix?.actions).toEqual(expect.arrayContaining(["cells", "setCell"]))
    const ref = matrix!.ref

    const byName = await agent.act({ steps: [{ ref: "Pedido vencido — Sonido", action: "setChecked", args: [false] }] })
    expect(byName.ok, byName.error?.message).toBe(true)
    const byAction = await agent.act({
      steps: [
        { ref, action: "setCell", args: ["Menciones", "Aviso del sistema", false] },
        { ref, action: "setCell", args: [AlertKind.mention, "muted"] },
      ],
    })
    expect(byAction.ok, byAction.error?.message).toBe(true)
    expect(checked("Pedido vencido — Sonido")).toBe("false")
    expect(checked("Menciones — Aviso del sistema")).toBe("false")
    expect(checked("Silenciar Menciones")).toBe("true")
    expect((await agent.act({ steps: [{ ref, action: "cells" }] })).ok).toBe(true)

    const unknown = await agent.act({ steps: [{ ref, action: "setCell", args: ["Pedidos", "Sonido"] }] })
    expect(unknown.ok).toBe(false)
    expect(parseActionRefusal(unknown.error)).toMatchObject({ action: "setCell", kind: "unavailable" })
    expect(unknown.error?.message).toContain('the kinds are "orderDue", "mention"')

    const saved = await agent.act({ steps: [{ ref: "Guardar", action: "press" }] })
    expect(saved.ok, saved.error?.message).toBe(true)
    await waitFor(() =>
      expect(preferences.getSnapshot().values).toMatchObject({
        muted: [AlertKind.mention],
        native: [AlertKind.orderDue],
        sound: [AlertKind.mention],
      }),
    )
  })

  test("preferences without channels keep the muted kinds as one group", async () => {
    const preferences = defineNotificationPreferences({
      id: "alerts",
      kinds: [AlertKind.orderDue, AlertKind.mention],
      storage: memoryPreferences(),
    })
    render(<Alerts settings={preferences} />)
    const muted = await screen.findByRole("group", { name: "Silenciadas" })
    expect(within(muted).getByRole("checkbox", { name: "Menciones" })).toBeTruthy()
    expect(screen.queryByRole("table")).toBeNull()
  })
})

test("the matrix primitive renders the same on the server", () => {
  checkServer(notificationMatrixAgent, {}, `<root aria-label="Tipos"></root>`)
})
