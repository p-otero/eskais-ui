import { afterEach, describe, expect, test } from "vitest"

import { AppearanceChoice } from "../../src/entry/blocks.ts"
import {
  AppearanceColorScheme,
  AppearanceDensity,
  AppearancePalette,
  AppearanceTheme,
  defineAppearance,
  type AppearanceTarget,
} from "../../src/appearance/appearance.ts"
import { cookiePreferences, defineSettings, memoryPreferences, SettingsScope } from "../../src/entry/settings.ts"
import { AppearanceRadius } from "../../src/appearance/appearance-core.ts"
import { choiceField, createSession, defineValues } from "../../src/index.ts"
import { tabHub } from "../session/tab-hub.ts"
import { allowed, denied } from "../decisions.ts"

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

const Permission = { appearanceUpdate: "appearance.update" } as const
const admin = createSession({ user: {}, permissions: [Permission.appearanceUpdate] })
const member = createSession({ user: {} })
const onlyAdmins = ({ has }: { has: (permission: string) => boolean }) =>
  has(Permission.appearanceUpdate) || { allowed: false, reason: "Administrators only." }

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
    expect(await appearance.user?.set({ theme: Brand.night })).toEqual(allowed)
    expect(appearance.getSnapshot()).toMatchObject({ theme: Brand.night, colorScheme: AppearanceColorScheme.dark })
    const refused = await appearance.user?.apply({ theme: AppearanceTheme.glass })
    expect(refused).toEqual(denied(expect.stringContaining("glass")))
    expect(appearance.getSnapshot().theme).toBe(Brand.night)
  })

  test("a person's inherit follows the organisation's look, and their own value wins", async () => {
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      organization: {
        storage: memoryPreferences({
          "settings.appearance-organization": { ...defineAppearance().defaults, theme: AppearanceTheme.glass },
        }),
        can: onlyAdmins,
      },
      crossTab: false,
    })
    expect(appearance.user?.getSnapshot().values.theme).toBe(AppearanceChoice.inherit)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.glass)

    expect(await appearance.user?.set({ theme: AppearanceTheme.liquid })).toEqual(allowed)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.liquid)

    expect(await appearance.organization?.set({ radius: AppearanceRadius.full }, { session: admin })).toEqual(allowed)
    expect(appearance.getSnapshot()).toMatchObject({ theme: AppearanceTheme.liquid, radius: AppearanceRadius.full })

    expect(await appearance.user?.reset()).toEqual(allowed)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.glass)
  })

  test("the organisation's look asks its can, and a person who may not can still change their own", async () => {
    const asked: unknown[] = []
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      organization: {
        storage: memoryPreferences(),
        can: (context) => {
          asked.push(context.user)
          return onlyAdmins(context)
        },
      },
      crossTab: false,
    })
    expect(appearance.organization?.check({ session: member })).toEqual(denied("Administrators only."))
    expect(asked).toEqual([member.user])
    expect(appearance.organization?.check({ session: admin })).toEqual(allowed)
    expect(await appearance.organization?.set({ theme: AppearanceTheme.glass }, { session: member })).toEqual(
      denied("Administrators only."),
    )
    expect(appearance.user?.check({ session: member })).toEqual(allowed)
    expect(await appearance.user?.set({ theme: AppearanceTheme.glass }, { session: member })).toEqual(allowed)
  })

  test("scope app makes the one look the organisation's", async () => {
    const appearance = defineAppearance({ scope: SettingsScope.app, storage: memoryPreferences(), crossTab: false })
    expect(appearance.user).toBeUndefined()
    expect(appearance.organization?.id).toBe("appearance")
    expect(appearance.organization?.scope).toBe(SettingsScope.app)
    expect(await appearance.organization?.set({ density: AppearanceDensity.compact }, { session: admin })).toEqual(
      allowed,
    )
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
    ).toEqual(allowed)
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
    expect(await one.user?.set({ density: AppearanceDensity.compact })).toEqual(allowed)
    expect(two.getSnapshot().density).toBe(AppearanceDensity.compact)
    stop()
  })
})

describe("defineSettings attach", () => {
  test("attached twice, it reads the store once and stays attached until both detach", async () => {
    let reads = 0
    const hub = tabHub()
    const fields = {
      theme: choiceField(defineValues({ default: "Default", glass: "Glass", liquid: "Liquid" }), { required: true }),
    }
    const settings = defineSettings({
      id: "twice",
      fields,
      defaults: { theme: AppearanceTheme.default },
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
      fields,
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
