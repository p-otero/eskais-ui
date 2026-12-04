import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  cookiePreferences,
  createSession,
  defineSettings,
  memoryPreferences,
  ServiceErrorKind,
  ServiceFailure,
  serviceError,
  servicePreferences,
  settingsItem,
  settingsTitle,
  SettingsScope,
  defineLocale,
  resolveText,
  type PreferencesStore,
} from "../../src/index.ts"
import { tabHub } from "../session/tab-hub.ts"

const Density = { comfortable: "comfortable", compact: "compact" } as const

const schema = z.object({
  density: z.enum(Density),
  pageSize: z.number().int().min(10).max(100),
  email: z.email().or(z.literal("")),
})

const defaults = { density: Density.comfortable, pageSize: 25, email: "" }

afterEach(() => {
  document.cookie = "app-sdk.settings.appearance=; Max-Age=0; Path=/"
})

describe("defineSettings", () => {
  test("reads stored values over the defaults, and a rejected field keeps its default", async () => {
    const storage = memoryPreferences({ "settings.appearance": { density: Density.compact, pageSize: 5000 } })
    const settings = defineSettings({ key: "appearance", schema, defaults, storage })
    expect(settings.getSnapshot().values).toEqual({ density: Density.compact, pageSize: 25, email: "" })
    expect(await settings.load()).toEqual({ density: Density.compact, pageSize: 25, email: "" })
    expect(settings.read("garbage")).toEqual(defaults)
  })

  test("writes at once, refuses a value the schema rejects, and rolls back a failed write", async () => {
    let fail = false
    const values = new Map<string, unknown>()
    const storage: PreferencesStore = {
      get: (key) => values.get(key),
      set: async (key, value) => {
        await Promise.resolve()
        if (fail) throw new ServiceFailure(serviceError(ServiceErrorKind.network, "offline"))
        values.set(key, value)
      },
    }
    const settings = defineSettings({ key: "appearance", schema, defaults, storage, crossTab: false })
    const saving = settings.set({ pageSize: 50 })
    expect(settings.getSnapshot()).toMatchObject({ values: { pageSize: 50 }, saving: true })
    expect(await saving).toBe(true)
    expect(values.get("settings.appearance")).toEqual({ ...defaults, pageSize: 50 })
    const refused = await settings.set({ email: "not an email" })
    expect(refused).toMatchObject({ allowed: false })
    fail = true
    const failed = settings.set({ density: Density.compact })
    expect(settings.getSnapshot().values.density).toBe(Density.compact)
    expect(await failed).toEqual({ allowed: false, reason: "offline" })
    expect(settings.getSnapshot()).toMatchObject({
      values: { density: Density.comfortable, pageSize: 50 },
      saving: false,
      error: { kind: ServiceErrorKind.network },
    })
  })

  test("app-wide settings ask the session first", async () => {
    const settings = defineSettings({
      key: "billing",
      schema,
      defaults,
      storage: memoryPreferences(),
      scope: SettingsScope.app,
      crossTab: false,
    })
    const clerk = createSession({ user: {}, can: () => ({ allowed: false, reason: "Administrators only." }) })
    expect(await settings.set({ pageSize: 50 }, { session: clerk })).toEqual({
      allowed: false,
      reason: "Administrators only.",
    })
    expect(settings.check({ session: createSession({ user: {}, can: () => false }), notAllowed: "No." })).toEqual({
      allowed: false,
      reason: "No.",
    })
    expect(await settings.set({ pageSize: 50 }, { session: createSession({ user: {} }) })).toBe(true)
  })

  test("a change in one tab shows in the others", async () => {
    const channel = tabHub()
    const storage = memoryPreferences()
    const first = defineSettings({ key: "appearance", schema, defaults, storage, channel: channel() })
    const second = defineSettings({ key: "appearance", schema, defaults, storage, channel: channel() })
    const detach = [first.attach(), second.attach()]
    await first.set({ density: Density.compact })
    expect(second.getSnapshot().values.density).toBe(Density.compact)
    for (const off of detach) off()
  })

  test("cookies carry the values to the server", async () => {
    const storage = cookiePreferences()
    const settings = defineSettings({ key: "appearance", schema, defaults, storage, crossTab: false })
    await settings.set({ density: Density.compact })
    expect(document.cookie).toContain("app-sdk.settings.appearance=")
    const [name, value] = document.cookie.split("=")
    const jar = { get: (wanted: string) => (wanted === name ? { value: value ?? "" } : undefined) }
    expect(settings.fromCookies(jar)).toEqual({ ...defaults, density: Density.compact })
    const decoded = { get: () => ({ value: decodeURIComponent(value ?? "") }) }
    expect(settings.fromCookies(decoded)).toEqual({ ...defaults, density: Density.compact })
    expect(
      defineSettings({ key: "appearance", schema, defaults, storage: memoryPreferences() }).fromCookies(jar),
    ).toEqual(defaults)
    void storage.set("settings.appearance", null)
    expect(storage.get("settings.appearance")).toBeUndefined()
  })

  test("a server service stores them like a resource's records", async () => {
    const records = new Map<string, Record<string, unknown>>([["settings.appearance", { pageSize: 50 }]])
    const service = {
      get: vi.fn((id: string) => {
        const found = records.get(id)
        return found
          ? Promise.resolve(found)
          : Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.notFound, "none")))
      }),
      update: vi.fn((id: string, patch: Record<string, unknown>) => {
        records.set(id, patch)
        return Promise.resolve(patch)
      }),
    }
    const storage = servicePreferences(service)
    expect(await storage.get("settings.appearance")).toEqual({ pageSize: 50 })
    expect(await storage.get("settings.other")).toBeUndefined()
    const settings = defineSettings({ key: "appearance", schema, defaults, storage, crossTab: false })
    expect(await settings.load()).toEqual({ ...defaults, pageSize: 50 })
    await settings.set({ email: "ana@example.com" })
    expect(records.get("settings.appearance")).toEqual({ ...defaults, pageSize: 50, email: "ana@example.com" })
  })

  test("a nav entry titled from the catalog", () => {
    const settings = defineSettings({ key: "appearance", schema, defaults })
    const locale = defineLocale("en", { messages: { settings: { appearance: { title: "Appearance" } } } })
    expect(resolveText(settingsItem(settings, { to: "/settings" }).label, locale)).toBe("Appearance")
    expect(settingsTitle(settings, defineLocale("en", { messages: { settingsScreen: { title: "Settings" } } }))).toBe(
      "Settings",
    )
  })
})
