import { defineLocale, defineLocales } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer, LocaleProvider, useText } from "@eskais/app-sdk/react"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavLocale } from "@/components/ui/nav-locale"
import { parseActionRefusal } from "@/lib/action-refusal"

import { axeViolations } from "./axe"

const agent = createAgent()

const english = defineLocale("en", { base: en, messages: { greeting: "Hello" } })
const spanish = defineLocale("es", { base: es, messages: { greeting: "Hola" } })

function Greeting() {
  return <p>{useText()("greeting")}</p>
}

afterEach(() => {
  cleanup()
  document.cookie = "lang=; Max-Age=0; Path=/"
})

describe("NavLocale", () => {
  test("lists the app's languages by their own names and switches the app without a reload", async () => {
    const user = userEvent.setup({ delay: null })
    const changed = vi.fn()
    const locales = defineLocales({
      locales: [english, spanish],
      default: "en",
      detect: false,
      persist: { cookie: "lang" },
      onChange: changed,
    })
    const { container } = render(
      <LocaleProvider locale="en" locales={locales}>
        <NavLocale />
        <Greeting />
      </LocaleProvider>,
    )
    const trigger = screen.getByRole("combobox", { name: "Language" })
    expect(trigger.textContent).toContain("English")
    expect(await axeViolations(container)).toEqual([])
    await user.click(trigger)
    await user.click(await screen.findByRole("option", { name: "Español" }))
    await waitFor(() => expect(screen.getByText("Hola")).toBeTruthy())
    expect(screen.getByRole("combobox", { name: "Idioma" }).textContent).toContain("Español")
    expect(changed).toHaveBeenCalledWith(spanish)
    expect(document.cookie).toContain("lang=es")
  })

  test("takes its name from a prop, and works under a DataLayer given the app's locales", () => {
    const locales = defineLocales({ locales: [english, spanish], default: "es", detect: false })
    render(
      <DataLayer locales={locales}>
        <NavLocale label="Choose a language" />
      </DataLayer>,
    )
    expect(screen.getByRole("combobox", { name: "Choose a language" }).textContent).toContain("Español")
  })

  test("agents switch by code or name, and a language the app doesn't ship fails with why", async () => {
    const locales = defineLocales({ locales: [english, spanish], default: "en", detect: false })
    render(
      <LocaleProvider locales={locales}>
        <NavLocale />
        <Greeting />
      </LocaleProvider>,
    )
    const ref = agent.snapshot().find((entry) => entry.component === "nav-locale")?.ref
    expect(ref).toBeTruthy()
    const set = await agent.act({ steps: [{ ref: ref!, action: "set", args: ["es"] }] })
    expect(set.ok, set.error?.message).toBe(true)
    await waitFor(() => expect(screen.getByText("Hola")).toBeTruthy())
    const byName = await agent.act({ steps: [{ ref: ref!, action: "set", args: ["English"] }] })
    expect(byName.ok, byName.error?.message).toBe(true)
    await waitFor(() => expect(screen.getByText("Hello")).toBeTruthy())
    const refused = await agent.act({ steps: [{ ref: ref!, action: "set", args: ["fr"] }] })
    expect(refused.ok).toBe(false)
    expect(parseActionRefusal(refused.error)).toMatchObject({
      action: "set",
      kind: "unavailable",
      text: "set isn't available: This app has no fr translation.",
    })
    expect(locales.current()).toBe(english)
  })
})
