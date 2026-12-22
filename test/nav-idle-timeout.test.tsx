import { createSessionHolds } from "@eskais/app-sdk/auth"
import { defineLocale, onSessionEnd } from "@eskais/app-sdk"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { act, cleanup, render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { NavIdleTimeout } from "@/components/ui/nav-idle-timeout"

import { axeViolations } from "./axe"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })
const locale = defineLocale("es", { base: es })

function Layer({ children }: { children: ReactNode }) {
  return <DataLayer locale={locale}>{children}</DataLayer>
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.UTC(2026, 11, 4, 10) })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  approve = false
})

const minute = 60_000

describe("NavIdleTimeout", () => {
  test("warns with a countdown in the DataLayer's language, and Stay signed in keeps the session", async () => {
    const onIdle = vi.fn()
    render(
      <NavIdleTimeout
        after={3 * minute}
        warnFor={minute}
        crossTab={false}
        holds={createSessionHolds()}
        onIdle={onIdle}
      />,
      {
        wrapper: Layer,
      },
    )
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(2 * minute + 18_000))
    const dialog = screen.getByRole("alertdialog", { name: "¿Sigues ahí?" })
    expect(dialog.textContent).toContain("Se cerrará tu sesión en 0:42.")
    expect(await axeViolations(dialog)).toEqual([])
    await act(async () => {
      screen.getByRole("button", { name: "Seguir conectado" }).click()
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(minute))
    expect(onIdle).not.toHaveBeenCalled()
  })

  test("running out flushes what listens for the session's end, then signs out", async () => {
    const order: string[] = []
    const off = onSessionEnd(() => order.push("flush"))
    render(
      <NavIdleTimeout
        after={2 * minute}
        warnFor={minute}
        crossTab={false}
        holds={createSessionHolds()}
        onIdle={() => {
          order.push("sign out")
        }}
      />,
      { wrapper: Layer },
    )
    await act(() => vi.advanceTimersByTimeAsync(2 * minute))
    expect(order).toEqual(["flush", "sign out"])
    expect(screen.queryByRole("alertdialog")).toBeNull()
    off()
  })

  test("an agent stays signed in freely, and signs out only with a person's approval", async () => {
    const onIdle = vi.fn()
    render(
      <NavIdleTimeout
        after={2 * minute}
        warnFor={minute}
        crossTab={false}
        holds={createSessionHolds()}
        onIdle={onIdle}
      />,
      {
        wrapper: Layer,
      },
    )
    await act(() => vi.advanceTimersByTimeAsync(minute))
    const stay = await agent.act({ steps: [{ ref: "¿Sigues ahí?", action: "press", args: ["Seguir conectado"] }] })
    expect(stay.ok, stay.error?.message).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(minute))
    expect(screen.getByRole("alertdialog")).toBeTruthy()
    const signOut = { steps: [{ ref: "¿Sigues ahí?", action: "press", args: ["Cerrar sesión"] }] }
    const refused = await agent.act(signOut)
    expect(refused.ok).toBe(false)
    expect(onIdle).not.toHaveBeenCalled()
    approve = true
    const approved = await agent.act(signOut)
    expect(approved.ok, approved.error?.message).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(onIdle).toHaveBeenCalledTimes(1)
  })
})
