import {
  AppearanceColorScheme,
  AppearanceDensity,
  AppearancePalette,
  AppearanceTheme,
  defineAppearance,
} from "@eskais/app-sdk/appearance"
import { memoryPreferences, SettingsScope, type PreferencesStore } from "@eskais/app-sdk/settings"
import { DecisionKind, RefusalKind } from "@eskais/app-sdk"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test } from "vitest"

import { NavAppearanceMenu, type NavAppearanceMenuFields } from "@/components/ui/nav-appearance-menu"
import { NavAppearanceProvider } from "@/components/ui/nav-appearance-provider"

import { axeViolations } from "./axe"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()
const html = document.documentElement
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))
const user = () => userEvent.setup({ delay: null })

afterEach(() => {
  cleanup()
  for (const name of ["class", "data-color-scheme", "data-theme", "data-palette", "data-density", "data-radius"])
    html.removeAttribute(name)
})

const fields: NavAppearanceMenuFields<
  typeof AppearanceTheme.default | typeof AppearanceTheme.glass,
  typeof AppearancePalette.default
> = {
  colorScheme: {
    label: "Colours",
    options: {
      [AppearanceColorScheme.system]: "System",
      [AppearanceColorScheme.light]: "Light",
      [AppearanceColorScheme.dark]: "Dark",
    },
  },
  density: {
    label: "Density",
    options: { [AppearanceDensity.default]: "Comfortable", [AppearanceDensity.compact]: "Compact" },
  },
}

function lookIn(storage: PreferencesStore = memoryPreferences()) {
  return defineAppearance({ storage, themes: ["default", "glass"], palettes: ["default"], crossTab: false })
}

function Menu({ appearance }: { appearance: ReturnType<typeof lookIn> }) {
  return (
    <main>
      <NavAppearanceProvider appearance={appearance}>
        <NavAppearanceMenu appearance={appearance} label="Appearance" fields={fields} />
      </NavAppearanceProvider>
    </main>
  )
}

describe("NavAppearanceMenu", () => {
  test("applies and keeps a choice as soon as it's made, with no DataLayer", async () => {
    const storage = memoryPreferences()
    const appearance = lookIn(storage)
    render(<Menu appearance={appearance} />)
    await user().click(screen.getByRole("button", { name: "Appearance" }))
    const colours = await screen.findByRole("radiogroup", { name: "Colours" })
    expect(within(colours).getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true")
    expect(screen.queryByRole("radiogroup", { name: /Theme/ })).toBeNull()
    await user().click(within(colours).getByRole("radio", { name: "Dark" }))
    await waitFor(() => expect(html.classList.contains("dark")).toBe(true))
    expect(html.getAttribute("data-color-scheme")).toBe(AppearanceColorScheme.dark)
    await user().click(screen.getByRole("radio", { name: "Compact" }))
    await waitFor(() => expect(html.getAttribute("data-density")).toBe(AppearanceDensity.compact))
    expect(await storage.get("settings.appearance")).toMatchObject({
      colorScheme: AppearanceColorScheme.dark,
      density: AppearanceDensity.compact,
    })
  })

  test("shows only the values the appearance offers, in the order given", async () => {
    const appearance = lookIn()
    render(
      <NavAppearanceMenu
        appearance={appearance}
        label="Appearance"
        fields={{
          theme: {
            label: "Theme",
            options: {
              [AppearanceTheme.glass]: "Glass",
              [AppearanceTheme.default]: "Plain",
              // @ts-expect-error -- liquid isn't one of this app's themes
              [AppearanceTheme.liquid]: "Liquid",
            },
          },
        }}
      />,
    )
    await user().click(screen.getByRole("button", { name: "Appearance" }))
    const theme = await screen.findByRole("radiogroup", { name: "Theme" })
    expect(
      within(theme)
        .getAllByRole("radio")
        .map((radio) => radio.textContent),
    ).toEqual(["Glass", "Plain"])
  })

  test("a change the store refuses stays unapplied and says why", async () => {
    const appearance = defineAppearance({
      storage: memoryPreferences(),
      scope: SettingsScope.app,
      themes: ["default", "glass"],
      palettes: ["default"],
      crossTab: false,
    })
    const refused = appearance.organization!
    const set = refused.set.bind(refused)
    refused.set = (patch, options) =>
      patch.density === AppearanceDensity.compact
        ? Promise.resolve({
            kind: DecisionKind.denied,
            code: RefusalKind.refused,
            reason: "Only administrators change the density.",
          })
        : set(patch, options)
    render(<Menu appearance={appearance} />)
    await user().click(screen.getByRole("button", { name: "Appearance" }))
    await user().click(await screen.findByRole("radio", { name: "Compact" }))
    expect((await screen.findByRole("alert")).textContent).toBe("Only administrators change the density.")
    expect(html.hasAttribute("data-density")).toBe(false)
    expect(screen.getByRole("radio", { name: "Comfortable" }).getAttribute("aria-checked")).toBe("true")
  })

  test("an agent opens it and sets a field by its words", async () => {
    const appearance = lookIn()
    render(<Menu appearance={appearance} />)
    await settle()
    const opened = await agent.act({ steps: [{ ref: "Appearance", action: "press" }] })
    expect(opened.ok, opened.error?.message).toBe(true)
    const components = agent.snapshot().filter(isOnPage)
    for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const result = await agent.act({ steps: [{ ref: "Colours", action: "setValue", args: ["light"] }] })
    expect(result.ok, result.error?.message).toBe(true)
    await waitFor(() => expect(appearance.getSnapshot().colorScheme).toBe(AppearanceColorScheme.light))
  })

  test("no axe violations, closed and open", async () => {
    const { container } = render(<Menu appearance={lookIn()} />)
    expect(await axeViolations(container)).toEqual([])
    await user().click(screen.getByRole("button", { name: "Appearance" }))
    await screen.findByRole("radiogroup", { name: "Colours" })
    expect(await axeViolations(document.body)).toEqual([])
  })
})
