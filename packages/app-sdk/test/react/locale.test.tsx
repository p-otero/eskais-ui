import { act, cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { dataLabelsOf } from "../../src/i18n/labels.ts"
import { appLocale } from "../../src/i18n/app-locale.ts"
import { defineApp, defineLocale, msg } from "../../src/index.ts"
import { defineLocales } from "../../src/i18n/define-locales.ts"
import {
  DataLayer,
  LocaleProvider,
  useDataLayer,
  useFormat,
  useLabels,
  useLocale,
  useLocales,
  useText,
} from "../../src/react/index.ts"
import { denied } from "../decisions.ts"

afterEach(() => {
  cleanup()
  locales.set("en")
})

const en = defineLocale("en", {
  messages: { bookings: { title: "Bookings", count: "{count, plural, one {# booking} other {# bookings}}" } },
})
const es = defineLocale("es", {
  messages: { bookings: { title: "Reservas", count: "{count, plural, one {# reserva} other {# reservas}}" } },
})

const locales = defineLocales({ locales: [en, es], default: "en", detect: false })

function Calendar() {
  const t = useText()
  const fmt = useFormat()
  return (
    <p>
      {t("bookings.title")} · {t(msg("bookings.count", { count: 2 }))} · {fmt.date("2027-03-15T09:00:00Z")} ·{" "}
      {fmt.currency(1234.5, "EUR")}
    </p>
  )
}

function Labels() {
  return <span>{useLabels(dataLabelsOf).save}</span>
}

function Switch() {
  const { code, setLocale } = useLocale()
  return (
    <button type="button" onClick={() => setLocale(code === "en" ? "es" : "en")}>
      {code}
    </button>
  )
}

function Picker() {
  const { current, available, set } = useLocales()
  return (
    <div>
      {available.map((locale) => (
        <button key={locale.code} type="button" onClick={() => set(locale.code)}>
          {locale.code}
        </button>
      ))}
      <span>current {current.code}</span>
    </div>
  )
}

function Code() {
  const { locale, localeCode } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  return (
    <span>
      {locale.code} {localeCode} {labels.save}
    </span>
  )
}

describe("LocaleProvider", () => {
  test("useText, msg() and useFormat work without a DataLayer, in the request's language", () => {
    render(
      <LocaleProvider locale="es" locales={locales} timeZone="Europe/Madrid">
        <Calendar />
      </LocaleProvider>,
    )
    expect(screen.getByText(/Reservas · 2 reservas · /u).textContent).toMatch(/15 mar 2027 · 1234,50\s€$/u)
  })

  test("the server's text hydrates without a mismatch", async () => {
    const tree = (
      <LocaleProvider locale="es" locales={locales} timeZone="UTC">
        <Calendar />
      </LocaleProvider>
    )
    const container = document.createElement("div")
    container.innerHTML = renderToString(tree)
    const served = container.textContent
    document.body.append(container)
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await act(async () => {
      hydrateRoot(container, tree)
      await Promise.resolve()
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    expect(container.textContent).toBe(served)
    container.remove()
  })

  test("setLocale switches without a reload, tells the app, and refuses a language it has no catalog for", async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    render(
      <LocaleProvider locale="en" locales={locales} onLocaleChange={changed}>
        <Switch />
        <Calendar />
      </LocaleProvider>,
    )
    expect(screen.getByText(/^Bookings/u)).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "en" }))
    expect(screen.getByText(/^Reservas/u)).toBeTruthy()
    expect(changed).toHaveBeenCalledWith("es")
    expect(document.documentElement.lang).toBe("es")
    let refused: unknown
    function Refuse() {
      const { setLocale } = useLocale()
      return (
        <button type="button" onClick={() => (refused = setLocale("fr"))}>
          fr
        </button>
      )
    }
    cleanup()
    render(
      <LocaleProvider locale="en" locales={locales}>
        <Refuse />
      </LocaleProvider>,
    )
    await user.click(screen.getByRole("button", { name: "fr" }))
    expect(refused).toEqual(denied("This app has no fr translation."))
  })

  test("text worded in the handler that switched the language speaks the new one", async () => {
    const user = userEvent.setup()
    const said: string[] = []
    function SwitchAndSay() {
      const { setLocale } = useLocale()
      const t = useText()
      return (
        <button
          type="button"
          onClick={() => {
            setLocale("es")
            said.push(t("bookings.title"), t(msg("bookings.count", { count: 1 })))
          }}
        >
          switch
        </button>
      )
    }
    async function saysSpanishAfterSwitching(tree: ReactNode) {
      said.length = 0
      locales.set("en")
      render(tree)
      await user.click(screen.getByRole("button", { name: "switch" }))
      expect(said).toEqual(["Reservas", "1 reserva"])
      cleanup()
    }
    await saysSpanishAfterSwitching(
      <LocaleProvider locale="en" locales={locales}>
        <SwitchAndSay />
      </LocaleProvider>,
    )
    await saysSpanishAfterSwitching(
      <DataLayer locale="en" app={defineApp({ locales: [en, es], localeChoice: { detect: false } })}>
        <SwitchAndSay />
      </DataLayer>,
    )
  })

  test("a DataLayer without a locale takes the provider's, and a code alone formats but shows keys", () => {
    render(
      <LocaleProvider locale={defineLocale("es", { base: es, messages: { save: "Guardar" } })}>
        <DataLayer>
          <Labels />
          <Calendar />
        </DataLayer>
      </LocaleProvider>,
    )
    expect(screen.getByText("Guardar")).toBeTruthy()
    expect(screen.getByText(/^Reservas/u)).toBeTruthy()
    cleanup()
    render(
      <LocaleProvider locale="es">
        <Calendar />
      </LocaleProvider>,
    )
    expect(screen.getByText(/^bookings\.title · bookings\.count · /u)).toBeTruthy()
  })

  test("with defineLocales: the server's code hydrates, useLocales switches, and the app's language follows", async () => {
    const user = userEvent.setup()
    const changed = vi.fn()
    const tree = (
      <LocaleProvider locale="es" locales={locales} onLocaleChange={changed}>
        <Calendar />
        <Picker />
      </LocaleProvider>
    )
    const container = document.createElement("div")
    container.innerHTML = renderToString(tree)
    document.body.append(container)
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    await act(async () => {
      hydrateRoot(container, tree)
      await Promise.resolve()
    })
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
    expect(container.textContent).toMatch(/^Reservas/u)
    expect(appLocale.get()).toBe(es)
    await user.click(screen.getByRole("button", { name: "en" }))
    expect(container.textContent).toMatch(/^Bookings/u)
    expect(screen.getByText("current en")).toBeTruthy()
    expect(changed).toHaveBeenCalledWith("en")
    expect(appLocale.get()).toBe(en)
    container.remove()
  })

  test("the DataLayer's language is always a Locale, with its code beside it", () => {
    render(
      <DataLayer locale="fr">
        <Code />
      </DataLayer>,
    )
    expect(screen.getByText("fr fr Save")).toBeTruthy()
  })

  test("without a provider the hooks say what they need", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined)
    expect(() => render(<Calendar />)).toThrow("need a <LocaleProvider> or a <DataLayer>")
    errors.mockRestore()
  })
})
