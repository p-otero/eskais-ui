import { afterEach, describe, expect, test } from "vitest"

import {
  AppearanceChoice,
  AppearanceColorScheme,
  AppearanceDensity,
  AppearancePalette,
  AppearanceRadius,
  AppearanceTheme,
  cookiePreferences,
  createSession,
  defineAppearance,
  defineSettings,
  memoryPreferences,
  SettingsAction,
  SettingsScope,
  type AppearanceTarget,
} from "../../src/index.ts"
import { tabHub } from "../session/tab-hub.ts"

const Brand = { plain: "plain", night: "night" } as const

afterEach(() => {
  document.cookie = "app-sdk.settings.appearance=; Max-Age=0; Path=/"
})

function recorder() {
  const seen: Record<string, string[]> = {}
  const field = (name: string) => ({
    set(value: string) {
      seen[name] = [...(seen[name] ?? []), value]
    },
  })
  const target: AppearanceTarget = {
    colorScheme: field("colorScheme"),
    theme: field("theme"),
    palette: field("palette"),
    density: field("density"),
    radius: field("radius"),
  }
  return { seen, target }
}

const admin = createSession({ user: {} })
const member = createSession({ user: {}, can: () => ({ allowed: false, reason: "Administrators only." }) })

describe("defineAppearance", () => {
  test("starts from the defaults, and a stored value the app doesn't ship takes its default", () => {
    const storage = memoryPreferences({ "settings.appearance": { theme: "neon", density: AppearanceDensity.compact } })
    const appearance = defineAppearance({ storage, crossTab: false })
    expect(appearance.user?.getSnapshot().values).toEqual({
      colorScheme: AppearanceColorScheme.system,
      theme: AppearanceTheme.default,
      palette: AppearancePalette.default,
      density: AppearanceDensity.compact,
      radius: AppearanceRadius.default,
    })
    expect(appearance.organization).toBeUndefined()
    expect(appearance.getSnapshot().density).toBe(AppearanceDensity.compact)
  })

  test("checks a write against the app's own themes and palettes, and refuses another with why", async () => {
    const appearance = defineAppearance({
      themes: [Brand.plain, Brand.night],
      palettes: [AppearancePalette.blue, AppearancePalette.green],
      defaults: { colorScheme: AppearanceColorScheme.dark },
      storage: memoryPreferences(),
      crossTab: false,
    })
    expect(appearance.defaults).toMatchObject({ theme: Brand.plain, palette: AppearancePalette.blue })
    expect(appearance.choices.theme).toEqual([Brand.plain, Brand.night])
    expect(await appearance.user?.set({ theme: Brand.night })).toBe(true)
    expect(appearance.getSnapshot()).toMatchObject({ theme: Brand.night, colorScheme: AppearanceColorScheme.dark })
    const refused = await appearance.user?.apply({ theme: AppearanceTheme.glass })
    expect(refused).toMatchObject({ allowed: false })
    expect(refused === true ? "" : refused?.reason).toContain("glass")
    expect(appearance.getSnapshot().theme).toBe(Brand.night)
  })

  test("a person's inherit follows the organisation's look, and their own value wins", async () => {
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      organization: {
        storage: memoryPreferences({
          "settings.appearance-organization": { ...defineAppearance().defaults, theme: AppearanceTheme.glass },
        }),
      },
      crossTab: false,
    })
    expect(appearance.user?.getSnapshot().values.theme).toBe(AppearanceChoice.inherit)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.glass)

    expect(await appearance.user?.set({ theme: AppearanceTheme.liquid })).toBe(true)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.liquid)

    expect(await appearance.organization?.set({ radius: AppearanceRadius.full }, { session: admin })).toBe(true)
    expect(appearance.getSnapshot()).toMatchObject({ theme: AppearanceTheme.liquid, radius: AppearanceRadius.full })

    expect(await appearance.user?.reset()).toBe(true)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.glass)
  })

  test("the organisation's look asks the session, and a person who may not can still change their own", async () => {
    const asked: unknown[] = []
    const session = createSession({
      user: {},
      can: (action, target) => {
        asked.push([action, target])
        return { allowed: false, reason: "Administrators only." }
      },
    })
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      organization: { storage: memoryPreferences() },
      crossTab: false,
    })
    expect(appearance.organization?.check({ session })).toEqual({ allowed: false, reason: "Administrators only." })
    expect(asked).toEqual([[SettingsAction.update, { resource: "settings", row: "appearance-organization" }]])
    expect(await appearance.organization?.set({ theme: AppearanceTheme.glass }, { session: member })).toMatchObject({
      allowed: false,
      reason: "Administrators only.",
    })
    expect(appearance.user?.check({ session: member })).toBe(true)
    expect(await appearance.user?.set({ theme: AppearanceTheme.glass }, { session: member })).toBe(true)
  })

  test("scope app makes the one look the organisation's", async () => {
    const appearance = defineAppearance({ scope: SettingsScope.app, storage: memoryPreferences(), crossTab: false })
    expect(appearance.user).toBeUndefined()
    expect(appearance.organization?.id).toBe("appearance")
    expect(appearance.organization?.scope).toBe(SettingsScope.app)
    expect(
      await appearance.organization?.set({ density: AppearanceDensity.compact }, { session: member }),
    ).toMatchObject({
      allowed: false,
    })
    expect(() =>
      defineAppearance({ scope: SettingsScope.app, organization: { storage: memoryPreferences() } }),
    ).toThrow(TypeError)
  })

  test("previews show unsaved values in the look until they're dropped", () => {
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      organization: { storage: memoryPreferences() },
      crossTab: false,
    })
    const before = appearance.getSnapshot()
    expect(appearance.getSnapshot()).toBe(before)
    appearance.preview(SettingsScope.app, { palette: AppearancePalette.violet })
    expect(appearance.getSnapshot().palette).toBe(AppearancePalette.violet)
    appearance.preview(SettingsScope.user, { palette: AppearancePalette.orange, theme: AppearanceChoice.inherit })
    expect(appearance.getSnapshot()).toMatchObject({
      palette: AppearancePalette.orange,
      theme: AppearanceTheme.default,
    })
    appearance.preview(SettingsScope.user, undefined)
    expect(appearance.getSnapshot().palette).toBe(AppearancePalette.violet)
    appearance.preview(SettingsScope.app, undefined)
    expect(appearance.getSnapshot()).toEqual(before)
  })

  test("attach keeps a target set to the look in effect", async () => {
    const appearance = defineAppearance({ storage: memoryPreferences(), crossTab: false })
    const { seen, target } = recorder()
    const detach = appearance.attach({ target })
    expect(seen.colorScheme).toEqual([AppearanceColorScheme.system])
    await appearance.user?.set({ colorScheme: AppearanceColorScheme.dark })
    expect(seen.colorScheme?.at(-1)).toBe(AppearanceColorScheme.dark)
    appearance.preview(SettingsScope.user, { radius: AppearanceRadius.none })
    expect(seen.radius?.at(-1)).toBe(AppearanceRadius.none)
    detach()
    appearance.preview(SettingsScope.user, { radius: AppearanceRadius.full })
    expect(seen.radius?.at(-1)).toBe(AppearanceRadius.none)
  })

  test("reads the request's cookies and renders the attributes for <html>", async () => {
    const appearance = defineAppearance({ storage: cookiePreferences(), crossTab: false })
    expect(
      await appearance.user?.set({ colorScheme: AppearanceColorScheme.dark, palette: AppearancePalette.green }),
    ).toBe(true)
    const cookie = document.cookie.split("; ").find((part) => part.startsWith("app-sdk.settings.appearance="))
    const jar = new Map([["app-sdk.settings.appearance", { value: cookie?.split("=")[1] ?? "" }]])
    const values = appearance.fromCookies(jar)
    expect(values).toMatchObject({ colorScheme: AppearanceColorScheme.dark, palette: AppearancePalette.green })
    expect(appearance.attributes(values)).toEqual({
      className: "dark",
      "data-color-scheme": AppearanceColorScheme.dark,
      "data-palette": AppearancePalette.green,
    })
    expect(appearance.attributes(appearance.defaults)).toEqual({ "data-color-scheme": AppearanceColorScheme.system })
  })

  test("a change in another tab shows in the look", async () => {
    const hub = tabHub()
    const storage = memoryPreferences()
    const one = defineAppearance({ storage, channel: hub() })
    const two = defineAppearance({ storage, channel: hub() })
    const stop = two.attach()
    one.attach()
    expect(await one.user?.set({ density: AppearanceDensity.compact })).toBe(true)
    expect(two.getSnapshot().density).toBe(AppearanceDensity.compact)
    stop()
  })
})

describe("defineSettings attach", () => {
  test("attached twice, it reads the store once and stays attached until both detach", async () => {
    let reads = 0
    const hub = tabHub()
    const settings = defineSettings({
      id: "twice",
      schema: defineAppearance().user!.options.schema,
      defaults: defineAppearance().defaults,
      storage: {
        get: () => {
          reads += 1
          return undefined
        },
        set: () => undefined,
      },
      channel: hub(),
    })
    const other = defineSettings({
      id: "twice",
      schema: settings.options.schema,
      defaults: settings.options.defaults,
      storage: memoryPreferences(),
      channel: hub(),
    })
    other.attach()
    const first = settings.attach()
    const second = settings.attach()
    expect(reads).toBe(1)
    first()
    await other.set({ theme: AppearanceTheme.glass })
    expect(settings.getSnapshot().values.theme).toBe(AppearanceTheme.glass)
    second()
    await other.set({ theme: AppearanceTheme.liquid })
    expect(settings.getSnapshot().values.theme).toBe(AppearanceTheme.glass)
  })
})
