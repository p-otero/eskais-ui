import {
  createSession,
  defineLocale,
  defineNotificationPreferences,
  defineSettings,
  memoryPreferences,
  SettingsScope,
  type PreferencesStore,
} from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { NavSettings } from "@/components/ui/nav-settings"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

const agent = createAgent()

const Density = { comfortable: "comfortable", compact: "compact" } as const

const schema = z.object({
  density: z.enum(Density),
  pageSize: z.number().int().min(10).max(100),
  email: z.email().or(z.literal("")),
})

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

function Layer({ children, session }: { children: ReactNode; session?: Parameters<typeof DataLayer>[0]["session"] }) {
  return (
    <DataLayer locale={locale} {...(session ? { session } : {})}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

function settingsIn(storage: PreferencesStore = memoryPreferences(), scope: SettingsScope = SettingsScope.user) {
  return defineSettings({ id: "preferences", schema, defaults, storage, scope, crossTab: false })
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
    const session = createSession({ user: {}, can: () => ({ allowed: false, reason: "Solo administración." }) })
    render(
      <Layer session={session}>
        <NavSettings settings={settingsIn(memoryPreferences(), SettingsScope.app)} />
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

describe("NavSettings with notification preferences", () => {
  test("a channel's kinds take their words once, from the catalog's values, for every channel", async () => {
    const user = userEvent.setup({ delay: null })
    const preferences = defineNotificationPreferences({
      id: "alerts",
      kinds: ["orderDue", "mention"],
      channels: ["native", "sound"],
      storage: memoryPreferences(),
    })
    const words = defineLocale("es", {
      base: es,
      messages: {
        settings: {
          alerts: {
            title: "Avisos",
            fields: { muted: "Silenciadas", native: "Aviso del sistema", sound: "Sonido" },
            values: { orderDue: "Pedido vencido", mention: "Menciones" },
          },
        },
      },
    })
    render(
      <DataLayer locale={words}>
        <NavSettings settings={preferences} />
      </DataLayer>,
    )
    const sound = await screen.findByRole("group", { name: "Sonido" })
    expect(within(sound).getByRole("checkbox", { name: "Pedido vencido" })).toBeTruthy()
    const native = screen.getByRole("group", { name: "Aviso del sistema" })
    expect(within(native).getByRole("checkbox", { name: "Menciones" })).toBeTruthy()
    await user.click(within(sound).getByRole("checkbox", { name: "Menciones" }))
    await user.click(screen.getByRole("button", { name: "Guardar" }))
    await waitFor(() => expect(preferences.getSnapshot().values.sound).toEqual(["orderDue"]))
    expect(preferences.getSnapshot().values.native).toEqual(["orderDue", "mention"])
  })
})
