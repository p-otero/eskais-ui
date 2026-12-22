import { afterEach, describe, expect, test, vi } from "vitest"

import { unstyled } from "../../src/appearance/appearance-styles.ts"
import { lightKit } from "../../src/appearance/light-kit.ts"
import { AppearanceTheme, defineAppearance } from "../../src/appearance/light.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { ownText } from "../../src/i18n/current-locale.ts"
import { appearanceScreenEn } from "../../src/i18n/catalog-en-appearance.ts"
import { defineAppearance as fullAppearance } from "../../src/appearance/appearance.ts"
import { allowed } from "../decisions.ts"

afterEach(() => {
  vi.restoreAllMocks()
  for (const style of document.head.querySelectorAll("style")) style.remove()
})

const stylesheet = (css: string) => {
  const style = document.createElement("style")
  style.textContent = css
  document.head.append(style)
}

const flush = () => new Promise<void>((done) => queueMicrotask(done))

describe("defineAppearance from the appearance entry", () => {
  test("its English words before the catalog loads are the catalog's", () => {
    const values = { value: "neon", choices: "default, glass" }
    expect(lightKit.text("appearanceScreen.notOneOf", values)).toBe(
      ownText({ appearanceScreen: appearanceScreenEn }, "appearanceScreen.notOneOf", values),
    )
  })

  test("refuses what the root entry refuses, with the same reason", async () => {
    const light = defineAppearance({ storage: memoryPreferences(), crossTab: false })
    const full = fullAppearance({ storage: memoryPreferences(), crossTab: false })
    // @ts-expect-error -- a theme the app doesn't ship
    const refused = await light.user?.set({ theme: "neon" })
    // @ts-expect-error -- a theme the app doesn't ship
    expect(refused).toEqual(await full.user?.set({ theme: "neon" }))
    expect(refused).not.toBe(true)
    await lightKit.ready()
    expect(await light.user?.set({ theme: AppearanceTheme.glass })).toEqual(allowed)
    expect(light.getSnapshot().theme).toBe(AppearanceTheme.glass)
  })

  test("gives the same script and attributes as the root entry", () => {
    const options = { storage: memoryPreferences(), defaults: { theme: AppearanceTheme.glass }, crossTab: false }
    expect(defineAppearance(options).script()).toBe(fullAppearance(options).script())
    expect(defineAppearance(options).attributes()).toEqual(fullAppearance(options).attributes())
  })
})

describe("a theme or palette with no stylesheet", () => {
  test("unstyled lists the values no selector names", () => {
    const selectors = [':root[data-theme="glass"]', "[data-palette=blue] .card", ".dark"]
    expect(unstyled(selectors, "data-theme", ["glass", "liquid"])).toEqual(["liquid"])
    expect(unstyled(selectors, "data-palette", ["blue", "green"])).toEqual(["green"])
  })

  test("attach warns once in development about each one offered", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    stylesheet('[data-theme="glass"] { color: red } @media (min-width: 1px) { [data-palette="blue"] { color: blue } }')
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      themes: ["default", "glass", "brand"],
      palettes: ["default", "blue"],
      crossTab: false,
    })
    appearance.attach()()
    appearance.attach()()
    await flush()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain('theme "brand"')
    expect(warn.mock.calls[0]?.[0]).not.toContain('palette "')
  })

  test("says nothing when every one offered is styled", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    stylesheet('[data-theme="glass"] { color: red }')
    defineAppearance({
      storage: memoryPreferences(),
      themes: ["default", "glass"],
      palettes: ["default"],
      crossTab: false,
    }).attach()()
    await flush()
    expect(warn).not.toHaveBeenCalled()
  })
})
