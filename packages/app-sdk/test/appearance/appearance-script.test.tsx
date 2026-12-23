import { createHash, webcrypto } from "node:crypto"

import { render } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"

import { AppearanceChoice } from "../../src/entry/blocks.ts"
import {
  AppearanceColorScheme,
  AppearanceDensity,
  AppearanceTheme,
  defineAppearance,
} from "../../src/appearance/appearance.ts"
import { cookiePreferences, localPreferences, memoryPreferences, SettingsScope } from "../../src/entry/settings.ts"
import { sessionPreferences } from "../../src/preferences/stores.ts"
import { AppearanceScript } from "../../src/react/entry/settings.ts"

const html = document.documentElement

function reset() {
  for (const name of html.getAttributeNames()) html.removeAttribute(name)
  html.className = ""
  localStorage.clear()
  sessionStorage.clear()
  document.cookie = "app-sdk.settings.appearance=; Max-Age=0; Path=/"
}

afterEach(() => {
  reset()
  vi.unstubAllGlobals()
})

function run(source: string) {
  Reflect.apply(new Function(source), undefined, [])
}

function prefersDark(dark: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: dark && query.includes("dark") }))
}

describe("appearance.script()", () => {
  test("puts the person's stored look on <html> before anything renders", async () => {
    const storage = localPreferences()
    const appearance = defineAppearance({ storage, crossTab: false })
    await storage.set("settings.appearance", {
      colorScheme: AppearanceColorScheme.dark,
      theme: AppearanceTheme.glass,
      density: AppearanceDensity.compact,
    })
    run(appearance.script())
    expect(html.getAttribute("data-color-scheme")).toBe(AppearanceColorScheme.dark)
    expect(html.classList.contains("dark")).toBe(true)
    expect(html.getAttribute("data-theme")).toBe(AppearanceTheme.glass)
    expect(html.getAttribute("data-density")).toBe(AppearanceDensity.compact)
    expect(html.hasAttribute("data-radius")).toBe(false)
  })

  test("writes the same attributes as attributes() does for the stored look", async () => {
    const storage = cookiePreferences()
    const appearance = defineAppearance({ storage, crossTab: false })
    await appearance.user?.set({ theme: AppearanceTheme.liquid, colorScheme: AppearanceColorScheme.light })
    html.removeAttribute("data-theme")
    run(appearance.script())
    const { className: _, ...expected } = appearance.attributes()
    for (const [name, value] of Object.entries(expected)) expect(html.getAttribute(name)).toBe(value)
    expect(html.classList.contains("dark")).toBe(false)
  })

  test("follows the system colour scheme when the look says system", () => {
    prefersDark(true)
    run(defineAppearance({ storage: localPreferences(), crossTab: false }).script())
    expect(html.getAttribute("data-color-scheme")).toBe(AppearanceColorScheme.system)
    expect(html.classList.contains("dark")).toBe(true)
  })

  test("a field the person leaves to the organisation takes the organisation's, then the default", async () => {
    prefersDark(false)
    const organization = { storage: sessionPreferences(), id: "brand" }
    const storage = localPreferences()
    const appearance = defineAppearance({ storage, organization, crossTab: false })
    await organization.storage.set("settings.brand", {
      theme: AppearanceTheme.glass,
      density: AppearanceDensity.compact,
    })
    await storage.set("settings.appearance", { theme: AppearanceChoice.inherit, density: AppearanceDensity.default })
    run(appearance.script())
    expect(html.getAttribute("data-theme")).toBe(AppearanceTheme.glass)
    expect(html.hasAttribute("data-density")).toBe(false)
  })

  test("a stored value the app doesn't offer, or a record that doesn't read, takes the default", () => {
    prefersDark(false)
    const appearance = defineAppearance({ storage: localPreferences(), themes: ["default", "glass"], crossTab: false })
    localStorage.setItem("app-sdk:settings.appearance", JSON.stringify({ theme: "liquid", radius: "huge" }))
    run(appearance.script())
    expect(html.hasAttribute("data-theme")).toBe(false)
    expect(html.hasAttribute("data-radius")).toBe(false)
    localStorage.setItem("app-sdk:settings.appearance", "{not json")
    expect(() => run(appearance.script())).not.toThrow()
  })

  test("a store with no place in the browser leaves the levels to the defaults", () => {
    prefersDark(false)
    const appearance = defineAppearance({
      storage: memoryPreferences({ "settings.appearance": { theme: AppearanceTheme.glass } }),
      defaults: { density: AppearanceDensity.compact },
      scope: SettingsScope.user,
      crossTab: false,
    })
    run(appearance.script())
    expect(html.hasAttribute("data-theme")).toBe(false)
    expect(html.getAttribute("data-density")).toBe(AppearanceDensity.compact)
  })

  test("a value can't close the inline script", () => {
    const appearance = defineAppearance({ themes: ["default", "</script><b>"], crossTab: false })
    expect(appearance.script()).not.toContain("</")
    expect(appearance.script()).toContain(String.raw`\u003c/script>`)
  })

  test("scriptHash is the CSP hash of the script", async () => {
    // Workaround: jsdom's `crypto` has no `subtle`; browsers and Node do.
    vi.stubGlobal("crypto", webcrypto)
    const appearance = defineAppearance({ crossTab: false })
    const digest = createHash("sha256").update(appearance.script()).digest("base64")
    expect(await appearance.scriptHash()).toBe(`'sha256-${digest}'`)
  })
})

describe("AppearanceScript", () => {
  test("renders the script inline with the request's nonce", () => {
    const appearance = defineAppearance({ crossTab: false })
    const markup = renderToString(<AppearanceScript appearance={appearance} nonce="r4nd0m" />)
    expect(markup).toBe(`<script nonce="r4nd0m">${appearance.script()}</script>`)
    const { container } = render(<AppearanceScript appearance={appearance} />)
    expect(container.querySelector("script")?.textContent).toBe(appearance.script())
  })
})
