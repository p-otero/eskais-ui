import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode, useState } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { createSession, defineController, memoryRouter } from "../../src/index.ts"
import {
  AppTestHarness,
  DataLayer,
  TEST_HARNESS_KEY,
  useController,
  useDialogs,
  useResourceList,
  type AppTestHarnessHandle,
} from "../../src/react/index.ts"
import { backoffice } from "../fixtures.ts"

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
})

function StandaloneScreen() {
  const [count, setCount] = useState(0)
  return (
    <div>
      <span data-testid="standalone-count">{count}</span>
      <button type="button" onClick={() => setCount((value) => value + 1)}>
        Inc
      </button>
    </div>
  )
}

describe("AppTestHarness", () => {
  test("atomically resets React useState, controllers, QueryClient, dialogs, storage and route without reloading", async () => {
    const { customers } = backoffice({ count: 30 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const router = memoryRouter("/customers")
    const onReset = vi.fn()
    let handle: AppTestHarnessHandle | undefined

    function CustomScreen() {
      const [localNote, setLocalNote] = useState("clean")
      const list = useResourceList(customers)
      const { state: ctrlState, actions: ctrlActions } = useController(({ autoStart }) =>
        defineController(
          (ctx) => {
            const count = ctx.state(0)
            return {
              read: () => ({ count: count.get() }),
              actions: { bump: () => count.update((value) => value + 1) },
            }
          },
          { autoStart },
        ),
      )
      const dialogs = useDialogs()
      return (
        <div>
          <span data-testid="note">{localNote}</span>
          <span data-testid="page">{list.state.page}</span>
          <span data-testid="rows">{list.rows.length}</span>
          <span data-testid="ctrl-count">{ctrlState.count}</span>
          <button type="button" onClick={() => setLocalNote("dirty")}>
            Dirty note
          </button>
          <button type="button" onClick={() => list.setState({ page: 2 })}>
            Page 2
          </button>
          <button type="button" onClick={() => ctrlActions.bump()}>
            Bump
          </button>
          <button type="button" onClick={() => void dialogs.confirm({ title: "Pending" }).catch(() => false)}>
            Ask
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} session={session} router={router}>
          <AppTestHarness onReset={onReset} onHandle={(next) => (handle = next)}>
            <CustomScreen />
          </AppTestHarness>
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => expect(screen.getByTestId("rows").textContent).toBe("25"))
    expect(handle).toBeDefined()
    expect(Reflect.get(globalThis, TEST_HARNESS_KEY)).toBe(handle)
    expect(handle?.activeControllers()).toBe(2)

    localStorage.setItem("leak", "1")
    sessionStorage.setItem("temp", "2")
    act(() => {
      screen.getByRole("button", { name: "Dirty note" }).click()
      screen.getByRole("button", { name: "Page 2" }).click()
      screen.getByRole("button", { name: "Bump" }).click()
    })
    await waitFor(() => expect(screen.getByTestId("rows").textContent).toBe("5"))
    expect(screen.getByTestId("note").textContent).toBe("dirty")
    expect(screen.getByTestId("page").textContent).toBe("2")
    expect(screen.getByTestId("ctrl-count").textContent).toBe("1")

    await act(async () => {
      await handle?.reset({ route: "/orders" })
    })

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(handle?.epoch()).toBe(1)
    expect(router.location().pathname).toBe("/orders")
    expect(localStorage.getItem("leak")).toBeNull()
    expect(sessionStorage.getItem("temp")).toBeNull()
    expect(screen.getByTestId("note").textContent).toBe("clean")
    expect(screen.getByTestId("page").textContent).toBe("1")
    expect(screen.getByTestId("ctrl-count").textContent).toBe("0")
    expect(screen.getByTestId("rows").textContent).toBe("25")
    expect(handle?.activeControllers()).toBe(2)

    rendered.unmount()
    expect(Reflect.get(globalThis, TEST_HARNESS_KEY)).toBeUndefined()
  })

  test("settled() waits for UI SDK transition attributes and tracked async controller work", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    let handle: AppTestHarnessHandle | undefined
    let finishWork: (() => void) | undefined

    function Screen() {
      const { actions } = useController(({ autoStart }) =>
        defineController(
          (ctx) => ({
            read: () => ({ ok: true }),
            actions: {
              start: () =>
                ctx.track(
                  new Promise<void>((resolve) => {
                    finishWork = resolve
                  }),
                ),
            },
          }),
          { autoStart },
        ),
      )
      return (
        <button type="button" onClick={() => void actions.start()}>
          Start
        </button>
      )
    }

    render(
      <DataLayer client={client} session={session}>
        <AppTestHarness expose={false} onHandle={(next) => (handle = next)}>
          <Screen />
        </AppTestHarness>
      </DataLayer>,
    )

    expect(Reflect.get(globalThis, TEST_HARNESS_KEY)).toBeUndefined()

    const overlay = document.createElement("div")
    overlay.setAttribute("data-starting-style", "")
    document.body.append(overlay)

    act(() => screen.getByRole("button", { name: "Start" }).click())

    let resolved = false
    const waiting = handle?.settled().then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false)

    finishWork?.()
    await Promise.resolve()
    expect(resolved).toBe(false)

    overlay.removeAttribute("data-starting-style")
    await waiting
    expect(resolved).toBe(true)
    overlay.remove()
  })

  test("reset({ remount: false }) keeps mounted query observers alive and settles cleanly", async () => {
    const { customers } = backoffice({ count: 30 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const router = memoryRouter("/customers")
    let handle: AppTestHarnessHandle | undefined

    function ListScreen() {
      const list = useResourceList(customers)
      return (
        <div>
          <span data-testid="soft-page">{list.state.page}</span>
          <span data-testid="soft-rows">{list.rows.length}</span>
          <button type="button" onClick={() => list.setState({ page: 2 })}>
            Next
          </button>
        </div>
      )
    }

    render(
      <DataLayer client={client} session={session} router={router}>
        <AppTestHarness onHandle={(next) => (handle = next)}>
          <ListScreen />
        </AppTestHarness>
      </DataLayer>,
    )

    await waitFor(() => expect(screen.getByTestId("soft-rows").textContent).toBe("25"))
    act(() => screen.getByRole("button", { name: "Next" }).click())
    await waitFor(() => expect(screen.getByTestId("soft-rows").textContent).toBe("5"))

    await act(async () => {
      await handle?.reset({ remount: false, route: "/customers" })
    })

    expect(handle?.epoch()).toBe(0)
    expect(screen.getByTestId("soft-page").textContent).toBe("1")
    expect(screen.getByTestId("soft-rows").textContent).toBe("25")
  })

  test("works standalone without DataLayer or QueryClientProvider using an explicit router and onSettled", async () => {
    const router = memoryRouter("/home")
    const onReset = vi.fn()
    const onSettled = vi.fn(() => Promise.resolve())
    let handle: AppTestHarnessHandle | undefined

    render(
      <AppTestHarness router={router} onReset={onReset} onSettled={onSettled} onHandle={(next) => (handle = next)}>
        <StandaloneScreen />
      </AppTestHarness>,
    )

    expect(handle?.activeControllers()).toBe(0)
    localStorage.setItem("standalone-leak", "1")
    act(() => screen.getByRole("button", { name: "Inc" }).click())
    expect(screen.getByTestId("standalone-count").textContent).toBe("1")

    await handle?.reset({ route: "/docs/button" })

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(onSettled).toHaveBeenCalledTimes(1)
    expect(handle?.epoch()).toBe(1)
    expect(router.location().pathname).toBe("/docs/button")
    expect(localStorage.getItem("standalone-leak")).toBeNull()
    expect(screen.getByTestId("standalone-count").textContent).toBe("0")
  })

  test("does not mount harness or expose global handle when enabled is false", () => {
    const client = new QueryClient()
    const onHandle = vi.fn()
    render(
      <DataLayer client={client}>
        <AppTestHarness enabled={false} onHandle={onHandle}>
          <span data-testid="child">ok</span>
        </AppTestHarness>
      </DataLayer>,
    )
    expect(screen.getByTestId("child").textContent).toBe("ok")
    expect(onHandle).not.toHaveBeenCalled()
    expect(Reflect.get(globalThis, TEST_HARNESS_KEY)).toBeUndefined()
  })
})
