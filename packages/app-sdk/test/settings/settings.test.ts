import { afterEach, describe, expect, test, vi } from "vitest"

import {
  cookiePreferences,
  defineSettings,
  memoryPreferences,
  servicePreferences,
  settingsItem,
  SettingsScope,
  type PreferencesStore,
} from "../../src/entry/settings.ts"
import {
  choiceField,
  createSession,
  defineLocale,
  defineValues,
  numberField,
  resolveText,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  TextFormat,
} from "../../src/index.ts"
import { settingsTitle } from "../../src/entry/blocks.ts"
import { tabHub } from "../session/tab-hub.ts"
import { allowed, denied } from "../decisions.ts"

const Density = { comfortable: "comfortable", compact: "compact" } as const

const fields = {
  density: choiceField(defineValues({ comfortable: "Comfortable", compact: "Compact" }), { required: true }),
  pageSize: numberField({ required: true, integer: true, min: 10, max: 100 }),
  email: textField({ format: TextFormat.email }),
}

const defaults = { density: Density.comfortable, pageSize: 25, email: "" }

afterEach(() => {
  document.cookie = "app-sdk.settings.appearance=; Max-Age=0; Path=/"
})

describe("defineSettings", () => {
  test("reads stored values over the defaults, and a rejected field keeps its default", async () => {
    const storage = memoryPreferences({ "settings.appearance": { density: Density.compact, pageSize: 5000 } })
    const settings = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
    })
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
    const settings = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
      crossTab: false,
    })
    const saving = settings.set({ pageSize: 50 })
    expect(settings.getSnapshot()).toMatchObject({ values: { pageSize: 50 }, isPending: true })
    expect(await saving).toEqual(allowed)
    expect(values.get("settings.appearance")).toEqual({ ...defaults, pageSize: 50 })
    const refused = await settings.set({ email: "not an email" })
    expect(refused).toEqual(denied())
    fail = true
    const failed = settings.set({ density: Density.compact })
    expect(settings.getSnapshot().values.density).toBe(Density.compact)
    expect(await failed).toEqual(denied("offline"))
    expect(settings.getSnapshot()).toMatchObject({
      values: { density: Density.comfortable, pageSize: 50 },
      isPending: false,
      error: { kind: ServiceErrorKind.network },
    })
  })

  test("app-wide settings ask their can first", async () => {
    const Permission = { billingUpdate: "billing.update", billingRead: "billing.read" } as const
    const settings = defineSettings({
      id: "billing",
      fields,
      defaults,
      storage: memoryPreferences(),
      scope: SettingsScope.app,
      crossTab: false,
      can: ({ has }) =>
        has(Permission.billingUpdate) ||
        (has(Permission.billingRead) && { allowed: false, reason: "Administrators only." }),
    })
    const clerk = createSession({ user: {}, permissions: [Permission.billingRead] })
    expect(await settings.set({ pageSize: 50 }, { session: clerk })).toEqual(denied("Administrators only."))
    expect(settings.check({ session: createSession({ user: {} }), notAllowed: "No." })).toEqual(denied("No."))
    const admin = createSession({ user: {}, permissions: [Permission.billingUpdate] })
    expect(await settings.set({ pageSize: 50 }, { session: admin })).toEqual(allowed)
  })

  test("a change in one tab shows in the others", async () => {
    const channel = tabHub()
    const storage = memoryPreferences()
    const first = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
      channel: channel(),
    })
    const second = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
      channel: channel(),
    })
    const detach = [first.attach(), second.attach()]
    await first.set({ density: Density.compact })
    expect(second.getSnapshot().values.density).toBe(Density.compact)
    for (const off of detach) off()
  })

  test("cookies carry the values to the server", async () => {
    const storage = cookiePreferences()
    const settings = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
      crossTab: false,
    })
    await settings.set({ density: Density.compact })
    expect(document.cookie).toContain("app-sdk.settings.appearance=")
    const [name, value] = document.cookie.split("=")
    const jar = { get: (wanted: string) => (wanted === name ? { value: value ?? "" } : undefined) }
    expect(settings.fromCookies(jar)).toEqual({ ...defaults, density: Density.compact })
    const decoded = { get: () => ({ value: decodeURIComponent(value ?? "") }) }
    expect(settings.fromCookies(decoded)).toEqual({ ...defaults, density: Density.compact })
    expect(
      defineSettings({
        id: "appearance",
        fields,
        defaults,
        storage: memoryPreferences(),
      }).fromCookies(jar),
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
    const settings = defineSettings({
      id: "appearance",
      fields,
      defaults,
      storage,
      crossTab: false,
    })
    expect(await settings.load()).toEqual({ ...defaults, pageSize: 50 })
    await settings.set({ email: "ana@example.com" })
    expect(records.get("settings.appearance")).toEqual({ ...defaults, pageSize: 50, email: "ana@example.com" })
  })

  test("a nav entry titled from the catalog", () => {
    const settings = defineSettings({
      id: "appearance",
      fields,
      defaults,
    })
    const locale = defineLocale("en", { messages: { settings: { appearance: { title: "Appearance" } } } })
    expect(resolveText(settingsItem(settings, { to: "/settings" }).label, locale)).toBe("Appearance")
    expect(settingsTitle(settings, defineLocale("en", { messages: { settingsScreen: { title: "Settings" } } }))).toBe(
      "Settings",
    )
  })
})
