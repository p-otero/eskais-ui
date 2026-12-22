import { AppearanceChoice } from "@eskais/app-sdk/blocks"
import { memoryPreferences, SettingsScope, type PreferencesStore } from "@eskais/app-sdk/settings"
import {
  AppearanceColorScheme,
  AppearanceDensity,
  AppearancePalette,
  AppearanceTheme,
  defineAppearance,
} from "@eskais/app-sdk/appearance"
import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { SettingsHydration } from "@eskais/app-sdk/settings/react"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { checkServer } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavAppearance, NavAppearanceProvider } from "@/components/ui/nav-appearance"
import { navAppearanceAgent } from "@/components/ui/nav-appearance-primitive"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

const agent = createAgent()
const locale = defineLocale("en", { base: en })

const Permission = { appearanceOrganization: "appearance.organization" } as const
const admin = { permissions: [Permission.appearanceOrganization] }
const member = { permissions: [] }

function Layer({ children, session }: { children: ReactNode; session?: { permissions: readonly string[] } }) {
  return (
    <DataLayer locale={locale} {...(session ? { user: session } : {})}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

function personal(storage: PreferencesStore = memoryPreferences()) {
  return defineAppearance({ storage, crossTab: false })
}

function withOrganization(organization: PreferencesStore = memoryPreferences()) {
  return defineAppearance({
    storage: memoryPreferences(),
    organization: {
      storage: organization,
      can: ({ has }) => has(Permission.appearanceOrganization) || { allowed: false, reason: "Administrators only." },
    },
    crossTab: false,
  })
}

const html = document.documentElement

afterEach(() => {
  cleanup()
  for (const name of ["class", "data-color-scheme", "data-theme", "data-palette", "data-density", "data-radius"])
    html.removeAttribute(name)
})

describe("NavAppearance", () => {
  test("names every control, shows a change on <html> at once and keeps it with Save", async () => {
    const user = userEvent.setup({ delay: null })
    const storage = memoryPreferences()
    const appearance = personal(storage)
    render(
      <Layer>
        <NavAppearanceProvider appearance={appearance}>
          <NavAppearance appearance={appearance} />
        </NavAppearanceProvider>
      </Layer>,
    )
    const root = screen.getByRole("group", { name: "Appearance" })
    expect(screen.getByRole("radiogroup", { name: "Colour scheme" })).toBeTruthy()
    expect(screen.getByRole("radiogroup", { name: "Palette" })).toBeTruthy()
    expect(screen.getByRole("radiogroup", { name: "Density" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Theme" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Corners" })).toBeTruthy()
    expect(await axeViolations(root)).toEqual([])

    await user.click(screen.getByRole("radio", { name: "Dark" }))
    await user.click(screen.getByRole("radio", { name: "Violet" }))
    expect(html.classList.contains("dark")).toBe(true)
    expect(html.dataset.palette).toBe(AppearancePalette.violet)
    expect(storage.get("settings.appearance")).toBeUndefined()

    await user.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(storage.get("settings.appearance")).toMatchObject({
        colorScheme: AppearanceColorScheme.dark,
        palette: AppearancePalette.violet,
      }),
    )
    expect(html.dataset.palette).toBe(AppearancePalette.violet)
    expect(screen.getByRole("button", { name: "Restore defaults" }).dataset.agentConfirm).toBeTruthy()
  })

  test("Discard drops the preview, and leaving the screen does too", async () => {
    const user = userEvent.setup({ delay: null })
    const appearance = personal()
    const { rerender } = render(
      <Layer>
        <NavAppearanceProvider appearance={appearance}>
          <NavAppearance appearance={appearance} />
        </NavAppearanceProvider>
      </Layer>,
    )
    await user.click(screen.getByRole("radio", { name: "Compact" }))
    expect(html.dataset.density).toBe(AppearanceDensity.compact)
    await user.click(screen.getByRole("button", { name: "Discard changes" }))
    expect(html.dataset.density).toBeUndefined()

    await user.click(screen.getByRole("radio", { name: "Compact" }))
    rerender(
      <Layer>
        <NavAppearanceProvider appearance={appearance} />
      </Layer>,
    )
    expect(html.dataset.density).toBeUndefined()
  })

  test("a store that fails keeps the change unsaved and says why", async () => {
    const user = userEvent.setup({ delay: null })
    const failing: PreferencesStore = {
      get: () => undefined,
      set: () => Promise.reject(new TypeError("Failed to fetch")),
    }
    const appearance = personal(failing)
    render(
      <Layer>
        <NavAppearance appearance={appearance} />
      </Layer>,
    )
    await user.click(screen.getByRole("radio", { name: "Light" }))
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText(en.errors.network, {}, { timeout: 8000 })).toBeTruthy()
    expect(appearance.user?.getSnapshot().values.colorScheme).toBe(AppearanceColorScheme.system)
    expect(appearance.getSnapshot().colorScheme).toBe(AppearanceColorScheme.light)
  })

  test("people who may change the organisation's look get its form; each of their own fields can follow it", async () => {
    const user = userEvent.setup({ delay: null })
    const organization = memoryPreferences({
      "settings.appearance-organization": { ...defineAppearance().defaults, theme: AppearanceTheme.glass },
    })
    const forAdmin = withOrganization(organization)
    render(
      <Layer session={admin}>
        <NavAppearance appearance={forAdmin} />
      </Layer>,
    )
    const theirs = screen.getByRole("region", { name: "Organisation appearance" })
    const mine = screen.getByRole("region", { name: "Your appearance" })
    expect(within(mine).getByRole("radio", { name: "Organisation default (System)" })).toBeTruthy()
    expect(within(mine).getByRole("combobox", { name: "Theme" }).textContent).toContain("Organisation default (Glass)")

    await user.click(within(theirs).getByRole("radio", { name: "Compact" }))
    await user.click(within(theirs).getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(organization.get("settings.appearance-organization")).toMatchObject({
        density: AppearanceDensity.compact,
      }),
    )
    expect(forAdmin.getSnapshot().density).toBe(AppearanceDensity.compact)
    expect(forAdmin.user?.getSnapshot().values.density).toBe(AppearanceChoice.inherit)
    cleanup()

    render(
      <Layer session={member}>
        <NavAppearance appearance={withOrganization(organization)} />
      </Layer>,
    )
    expect(screen.queryByRole("region", { name: "Organisation appearance" })).toBeNull()
    expect(screen.getByRole("region", { name: "Your appearance" })).toBeTruthy()
  })

  test("agents read the look and set a level, and a refused level, permission or value fails with why", async () => {
    const appearance = withOrganization()
    render(
      <Layer session={member}>
        <NavAppearance appearance={appearance} />
      </Layer>,
    )
    const ref = agent.snapshot().find((entry) => entry.component === "nav-appearance")?.ref
    expect(ref).toBeTruthy()
    const read = await agent.act({ steps: [{ ref: ref!, action: "values" }] })
    expect(read.ok).toBe(true)

    const set = await agent.act({ steps: [{ ref: ref!, action: "set", args: [{ theme: AppearanceTheme.liquid }] }] })
    expect(set.ok, set.error?.message).toBe(true)
    await waitFor(() => expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.liquid))

    const app = await agent.act({
      steps: [{ ref: ref!, action: "set", args: [{ theme: AppearanceTheme.glass }, SettingsScope.app] }],
    })
    expect(app.ok).toBe(false)
    expect(app.error?.message).toContain("Administrators only")
    expect(parseActionRefusal(app.error)).toMatchObject({ action: "set", kind: "unavailable" })

    const wrong = await agent.act({ steps: [{ ref: ref!, action: "set", args: [{ theme: "neon" }] }] })
    expect(wrong.ok).toBe(false)
    expect(wrong.error?.message).toContain("neon")

    const level = await agent.act({ steps: [{ ref: ref!, action: "set", args: [{}, "team"] }] })
    expect(level.ok).toBe(false)
    expect(appearance.getSnapshot().theme).toBe(AppearanceTheme.liquid)
  })

  test("renders on the server and hydrates with the server's look", async () => {
    const appearance = personal()
    const tree = (
      <Layer>
        <SettingsHydration values={{ appearance: { density: AppearanceDensity.compact } }}>
          <NavAppearanceProvider appearance={appearance}>
            <NavAppearance appearance={appearance} />
          </NavAppearanceProvider>
        </SettingsHydration>
      </Layer>
    )
    const markup = renderToString(tree)
    expect(markup).toContain("Colour scheme")
    const container = document.createElement("div")
    container.innerHTML = markup
    document.body.append(container)
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await act(async () => {
      hydrateRoot(container, tree)
      await Promise.resolve()
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    container.remove()
  })

  test("the agent group renders on the server", () => {
    checkServer(navAppearanceAgent, {}, `<root></root>`)
  })
})
