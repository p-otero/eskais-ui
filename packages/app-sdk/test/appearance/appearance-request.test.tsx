import { act } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { beforeEach, describe, expect, test, vi } from "vitest"

const request = vi.hoisted(() => ({ cookies: new Map<string, { name: string; value: string }>() }))

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(request.cookies),
  headers: () => Promise.resolve(new Headers()),
}))

const { readAppearance } = await import("../../src/next/server/index.ts")
const { SettingsHydration, useAppearance } = await import("../../src/react/entry/settings.ts")
const { AppearanceColorScheme, AppearanceDensity, AppearanceTheme, defineAppearance } =
  await import("../../src/appearance/appearance.ts")
const { cookiePreferences, memoryPreferences } = await import("../../src/entry/settings.ts")
const { AppearanceRadius } = await import("../../src/appearance/appearance-core.ts")

const cookieOf = (value: unknown) => ({ name: "", value: encodeURIComponent(JSON.stringify(value)) })

beforeEach(() => {
  request.cookies = new Map()
})

describe("readAppearance", () => {
  test("renders the person's cookie over the organisation's look the server read, for <html> and hydration", async () => {
    const appearance = defineAppearance({
      storage: cookiePreferences(),
      organization: { storage: memoryPreferences() },
      crossTab: false,
    })
    request.cookies.set("app-sdk.settings.appearance", cookieOf({ colorScheme: AppearanceColorScheme.dark }))
    const look = await readAppearance(appearance, {
      organization: { ...appearance.defaults, density: AppearanceDensity.compact, theme: AppearanceTheme.glass },
    })
    expect(look.values).toMatchObject({
      colorScheme: AppearanceColorScheme.dark,
      density: AppearanceDensity.compact,
      theme: AppearanceTheme.glass,
    })
    expect(look.attributes).toEqual({
      className: "dark",
      "data-color-scheme": AppearanceColorScheme.dark,
      "data-theme": AppearanceTheme.glass,
      "data-density": AppearanceDensity.compact,
    })
    expect(Object.keys(look.settings).toSorted()).toEqual(["appearance", "appearance-organization"])
  })

  test("a level kept elsewhere than cookies isn't handed to hydration", async () => {
    const appearance = defineAppearance({ storage: memoryPreferences(), crossTab: false })
    const look = await readAppearance(appearance)
    expect(look.settings).toEqual({})
    expect(look.attributes).toEqual({ "data-color-scheme": AppearanceColorScheme.system })
  })
})

describe("useAppearance", () => {
  test("renders the server's look first, so hydration matches", async () => {
    const appearance = defineAppearance({ storage: cookiePreferences(), crossTab: false })
    function Radius() {
      return <p>{useAppearance(appearance).radius}</p>
    }
    const tree = (
      <SettingsHydration values={{ appearance: { radius: AppearanceRadius.full } }}>
        <Radius />
      </SettingsHydration>
    )
    const html = renderToString(tree)
    expect(html).toContain(AppearanceRadius.full)
    document.cookie = `app-sdk.settings.appearance=${encodeURIComponent(JSON.stringify({ radius: AppearanceRadius.full }))}; Path=/`
    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await act(async () => {
      hydrateRoot(container, tree)
      await Promise.resolve()
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    expect(container.textContent).toBe(AppearanceRadius.full)
    container.remove()
    document.cookie = "app-sdk.settings.appearance=; Max-Age=0; Path=/"
  })
})
