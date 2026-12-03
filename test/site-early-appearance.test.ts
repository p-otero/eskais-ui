import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { appearanceScript } from "../registry/lib/appearance-state"
import { applyEarlyAppearance } from "../apps/site/src/early-appearance"
import { storageKeys } from "../apps/site/src/appearance-settings"

const html = document.documentElement

function reset() {
  for (const name of html.getAttributeNames()) html.removeAttribute(name)
  document.getElementById("theme-editor-glass")?.remove()
}

let systemDark = false

window.matchMedia = ((media: string) => ({
  get matches() {
    return systemDark
  },
  media,
  addEventListener() {},
  removeEventListener() {},
})) as unknown as typeof window.matchMedia

function shown() {
  const attributes = Object.fromEntries([...html.attributes].map(({ name, value }) => [name, value]))
  return { ...attributes, glass: document.getElementById("theme-editor-glass")?.textContent }
}

async function earlyHead() {
  vi.resetModules()
  const { appearance } = await import("../apps/site/src/appearance")
  new Function(appearanceScript(appearance))()
  applyEarlyAppearance()
}

async function applied() {
  vi.resetModules()
  const { appearance, themeEditor } = await import("../apps/site/src/appearance")
  appearance.apply()
  themeEditor.apply()
}

beforeEach(() => {
  globalThis.CSS ??= { supports: () => true } as unknown as typeof CSS
})

afterEach(() => {
  localStorage.clear()
  reset()
})

const visits: [string, Record<string, string>][] = [
  ["nothing saved", {}],
  ["dark", { colorScheme: "dark" }],
  ["light", { colorScheme: "light" }],
  ["values from an older release", { colorScheme: "sepia", theme: "neon", palette: "pink", density: "x", radius: "9" }],
  ["every axis", { theme: "glass", palette: "violet", density: "compact", radius: "sm", colorScheme: "dark" }],
  ["the defaults, saved", { theme: "default", palette: "neutral", density: "default", radius: "default" }],
  ["a tinted brand", { themeEditor: JSON.stringify({ brand: "oklch(0.5 0.2 150)", tint: 0.02, glass: 60 }) }],
  ["a tint alone", { themeEditor: JSON.stringify({ tint: 0.02, linkBrand: "oklch(0.5 0.1 20)" }) }],
  ["a broken theme", { themeEditor: "{" }],
]

for (const dark of [false, true]) {
  test.each(visits)(`sets what the app sets, with a ${dark ? "dark" : "light"} system and %s`, async (_, saved) => {
    systemDark = dark
    for (const [axis, value] of Object.entries(saved)) {
      localStorage.setItem(storageKeys[axis as keyof typeof storageKeys], value)
    }
    await earlyHead()
    const early = shown()
    reset()
    await applied()
    expect(early).toEqual(shown())
  })
}

test("marks a docs sidebar left collapsed", () => {
  localStorage.setItem(storageKeys.sidebar, "collapsed")
  applyEarlyAppearance()
  expect(html.hasAttribute("data-sidebar-collapsed")).toBe(true)
})
