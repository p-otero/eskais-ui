import { act, render, renderHook, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { cookiePreferences, defineSettings } from "../../src/entry/settings.ts"
import { createSessionHolds, sessionHolds } from "../../src/session/holds.ts"
import {
  choiceField,
  defineLocale,
  defineUrlState,
  defineValues,
  enumParam,
  memoryRouter,
  MoneyUnits,
  numberParam,
} from "../../src/index.ts"
import { IdleStatus } from "../../src/entry/auth.ts"
import { setAppMoney } from "../../src/money/app-money.ts"
import { DataLayer, useFormat, useUrlState } from "../../src/react/index.ts"
import { SettingsHydration, useSettings } from "../../src/react/entry/settings.ts"
import { useIdleHold, useIdleTimeout } from "../../src/react/entry/auth.ts"
import en from "../../locales/en.json"
import { allowed } from "../decisions.ts"

const locale = defineLocale("en", { base: en, timeZone: "Europe/Madrid" })

function wrap(router = memoryRouter("/dashboard")) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer router={router} locale={locale}>
        {children}
      </DataLayer>
    )
  }
}

afterEach(() => {
  vi.useRealTimers()
  document.cookie = "app-sdk.settings.look=; Max-Age=0; Path=/"
})

const filter = z.object({ status: z.enum(["all", "pending", "paid"]).default("all"), page: z.number().default(1) })

describe("useUrlState", () => {
  test("reads and writes typed params through the DataLayer's router", () => {
    const router = memoryRouter("/dashboard?status=paid&page=x&tab=2")
    const { result } = renderHook(() => useUrlState(filter), { wrapper: wrap(router) })
    expect(result.current[0]).toEqual({ status: "paid", page: 1 })
    act(() => result.current[1]({ page: 3 }))
    expect(router.location().search).toBe("?tab=2&status=paid&page=3")
    act(() => result.current[1]((current) => ({ status: current.status === "paid" ? "all" : "paid" })))
    expect(router.location().search).toBe("?tab=2&page=3")
    expect(result.current[0]).toEqual({ status: "all", page: 3 })
  })

  test("takes a defineUrlState of params, keeping each param's place", () => {
    const router = memoryRouter("/dashboard?status=paid&tab=2&page=2")
    const state = defineUrlState({
      status: enumParam(["all", "pending", "paid"], "all"),
      page: numberParam(1, { min: 1 }),
    })
    const { result } = renderHook(() => useUrlState(state), { wrapper: wrap(router) })
    expect(result.current[0]).toEqual({ status: "paid", page: 2 })
    act(() => result.current[1]({ status: "pending" }))
    expect(router.location().search).toBe("?status=pending&tab=2&page=2")
  })
})

const Density = { comfortable: "comfortable", compact: "compact" } as const

describe("useSettings", () => {
  test("renders the server's values first, then writes through to the store", async () => {
    const settings = defineSettings({
      id: "look",
      fields: {
        density: choiceField(defineValues({ comfortable: "Comfortable", compact: "Compact" }), { required: true }),
      },
      defaults: { density: Density.comfortable },
      storage: cookiePreferences(),
      crossTab: false,
    })
    function DensityText() {
      const { values } = useSettings(settings)
      return <p data-density={values.density}>{values.density}</p>
    }
    const tree = (
      <DataLayer locale={locale}>
        <SettingsHydration values={{ look: { density: Density.compact } }}>
          <DensityText />
        </SettingsHydration>
      </DataLayer>
    )
    const html = renderToString(tree)
    expect(html).toContain("compact")
    document.cookie = `app-sdk.settings.look=${encodeURIComponent(JSON.stringify({ density: Density.compact }))}; Path=/`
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
    expect(container.textContent).toBe("compact")
    container.remove()
  })

  test("set changes the values for every reader", async () => {
    const settings = defineSettings({
      id: "look",
      fields: {
        density: choiceField(defineValues({ comfortable: "Comfortable", compact: "Compact" }), { required: true }),
      },
      defaults: { density: Density.comfortable },
      storage: cookiePreferences(),
      crossTab: false,
    })
    const { result } = renderHook(() => useSettings(settings), { wrapper: wrap() })
    await act(async () => {
      expect(await result.current.set({ density: Density.compact })).toEqual(allowed)
    })
    expect(result.current.values.density).toBe(Density.compact)
    expect(result.current.decision).toEqual(allowed)
  })
})

describe("useFormat", () => {
  test("an amount reads in the app's currency and units, and a call's own units win", () => {
    setAppMoney({ currency: "EUR", units: MoneyUnits.minor })
    const { result, rerender } = renderHook(() => useFormat(), { wrapper: wrap() })
    expect(result.current.currency(1234)).toBe("€12.34")
    expect(result.current.currency(1234, "JPY")).toBe("¥1,234")
    expect(result.current.currency(12.34, "EUR", { minorUnits: false })).toBe("€12.34")
    setAppMoney({ currency: "EUR", units: MoneyUnits.major })
    rerender()
    expect(result.current.currency(12)).toBe("€12.00")
    expect(result.current.currency(1234, "EUR", { minorUnits: true })).toBe("€12.34")
  })

  test("formats in the DataLayer's language and zone, and prints a date for a relative time until hydrated", () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10, 0), toFake: ["Date"] })
    const placed = Date.UTC(2026, 11, 3, 23, 30)
    function Placed() {
      const fmt = useFormat({ currency: "EUR" })
      return <p>{`${fmt.relative(placed)} · ${fmt.currency(12)}`}</p>
    }
    const html = renderToString(
      <DataLayer locale={locale}>
        <Placed />
      </DataLayer>,
    )
    expect(html).toContain("Dec 4, 2026 · €12.00")
    render(<Placed />, { wrapper: wrap() })
    expect(screen.getByText(/ago|yesterday|in /u)).toBeTruthy()
  })

  test("renders a relative time again each minute, on the shared clock", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10, 0, 30) })
    const placed = Date.UTC(2026, 11, 4, 9, 59)
    function Placed() {
      const fmt = useFormat()
      return <p>{fmt.relative(placed)}</p>
    }
    render(<Placed />, { wrapper: wrap() })
    expect(screen.getByText("1 minute ago")).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(screen.getByText("2 minutes ago")).toBeTruthy()
  })

  test("a component that never shows a relative time doesn't render again when the minute ticks", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10, 0, 30) })
    let renders = 0
    function Total() {
      renders += 1
      const fmt = useFormat({ currency: "EUR" })
      return <p>{fmt.currency(12)}</p>
    }
    render(<Total />, { wrapper: wrap() })
    const afterMount = renders
    await act(() => vi.advanceTimersByTimeAsync(3 * 60_000))
    expect(renders).toBe(afterMount)
    expect(screen.getByText("€12.00")).toBeTruthy()
  })
})

describe("useIdleTimeout", () => {
  test("counts the warning down once a second and stays on request", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 4, 10) })
    const holds = createSessionHolds()
    const { result } = renderHook(() => useIdleTimeout({ after: 120_000, warnFor: 60_000, crossTab: false, holds }), {
      wrapper: wrap(),
    })
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(result.current.status).toBe(IdleStatus.warning)
    expect(result.current.secondsLeft).toBe(60)
    await act(() => vi.advanceTimersByTimeAsync(18_000))
    expect(result.current.secondsLeft).toBe(42)
    act(() => {
      expect(result.current.stay()).toEqual(allowed)
    })
    expect(result.current.status).toBe(IdleStatus.active)
    expect(result.current.secondsLeft).toBe(0)
  })

  test("useIdleHold holds the page's session while mounted", () => {
    const { unmount, rerender } = renderHook(({ active }) => useIdleHold("upload", { enabled: active }), {
      initialProps: { active: true },
    })
    expect(sessionHolds.getSnapshot()).toEqual(["upload"])
    rerender({ active: false })
    expect(sessionHolds.getSnapshot()).toEqual([])
    rerender({ active: true })
    unmount()
    expect(sessionHolds.getSnapshot()).toEqual([])
  })
})
