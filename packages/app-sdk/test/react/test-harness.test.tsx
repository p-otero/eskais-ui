import { QueryClient, useQuery } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode, useState } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { defineApp, defineController, memoryRouter } from "../../src/index.ts"
import { SettledTimeoutError } from "../../src/controller/settle.ts"
import {
  AppTestHarness,
  DataLayer,
  useController,
  useDialogs,
  useResourceList,
  type AppTestHarnessHandle,
} from "../../src/react/index.ts"
import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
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

function Stuck() {
  useQuery({ queryKey: ["stuck"], queryFn: () => new Promise<never>(() => undefined) })
  return null
}

function BusyCount() {
  useController(({ autoStart }) =>
    defineController(
      (ctx) => {
        ctx.isBusy(() => true)
        return { read: () => ({ ok: true }) }
      },
      { autoStart },
    ),
  )
  return null
}

describe("AppTestHarness", () => {
  test("atomically resets React useState, controllers, QueryClient, dialogs, storage and route without reloading", async () => {
    const { customers } = backoffice({ count: 30 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1, name: "Ana" }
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
        <DataLayer client={client} app={defineApp()} user={user} router={router}>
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
    const user = { id: 1, name: "Ana" }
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
      <DataLayer client={client} app={defineApp()} user={user}>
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
    const user = { id: 1, name: "Ana" }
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
      <DataLayer client={client} app={defineApp()} user={user} router={router}>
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

  test("observes a DataLayer mounted inside it, with its own client, scope and cache", async () => {
    const { customers } = backoffice({ count: 30 })
    const inner = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1, name: "Ana" }
    let handle: AppTestHarnessHandle | undefined

    function InnerList() {
      const list = useResourceList(customers)
      return (
        <div>
          <span data-testid="inner-page">{list.state.page}</span>
          <span data-testid="inner-rows">{list.rows.length}</span>
          <button type="button" onClick={() => list.setState({ page: 2 })}>
            Next
          </button>
        </div>
      )
    }

    render(
      <AppTestHarness onHandle={(next) => (handle = next)}>
        <DataLayer client={inner} app={defineApp()} user={user} router={memoryRouter("/customers")}>
          <InnerList />
        </DataLayer>
      </AppTestHarness>,
    )

    expect(handle?.layers()).toBe(1)
    expect(handle?.activeControllers()).toBe(1)
    await act(async () => {
      await handle?.settled()
    })
    expect(screen.getByTestId("inner-rows").textContent).toBe("25")

    act(() => screen.getByRole("button", { name: "Next" }).click())
    await waitFor(() => expect(screen.getByTestId("inner-rows").textContent).toBe("5"))
    await act(async () => {
      await handle?.reset()
    })

    expect(handle?.layers()).toBe(1)
    expect(screen.getByTestId("inner-page").textContent).toBe("1")
    expect(screen.getByTestId("inner-rows").textContent).toBe("25")
  })

  test("settled() names the query it still waits for when it times out", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let handle: AppTestHarnessHandle | undefined

    render(
      <DataLayer client={client}>
        <AppTestHarness onHandle={(next) => (handle = next)}>
          <Stuck />
        </AppTestHarness>
      </DataLayer>,
    )

    const failure: unknown = await handle?.settled({ timeoutMs: 100 }).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(SettledTimeoutError)
    expect(String(failure)).toContain('query: ["stuck"]')
    expect(handle?.pending()).toEqual([{ controller: "query", resource: undefined, work: '["stuck"]' }])
  })

  test("settled() names a query that never stops changing, and an onSettled that never ends", async () => {
    const client = new QueryClient()
    let handle: AppTestHarnessHandle | undefined
    const failure = async (onSettled: () => void | Promise<void>) => {
      render(
        <DataLayer client={client}>
          <AppTestHarness onSettled={onSettled} onHandle={(next) => (handle = next)}>
            <StandaloneScreen />
          </AppTestHarness>
        </DataLayer>,
      )
      const reason = await handle?.settled({ timeoutMs: 60 }).catch(String)
      cleanup()
      return reason
    }
    const restless = () => {
      client.setQueryData(["clock"], (tick: number | undefined) => (tick ?? 0) + 1)
    }

    expect(await failure(restless)).toContain('cache: ["clock"] keeps changing')
    expect(await failure(() => new Promise(() => undefined))).toContain("onSettled: its promise")
  })

  test("settled() stops waiting for a controller that unmounts while its request is on the way", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let handle: AppTestHarnessHandle | undefined

    const screenWith = (shown: boolean) => (
      <DataLayer client={client}>
        <AppTestHarness onHandle={(next) => (handle = next)}>{shown ? <BusyCount /> : null}</AppTestHarness>
      </DataLayer>
    )

    const rendered = render(screenWith(true))
    expect(handle?.pending()).toHaveLength(1)
    const waiting = handle?.settled({ timeoutMs: 1000 })
    rendered.rerender(screenWith(false))

    await expect(waiting).resolves.toBeUndefined()
    expect(handle?.pending()).toEqual([])
  })

  test("observes a DataLayer mounted beside it", async () => {
    const { customers } = backoffice({ count: 30 })
    const beside = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    let handle: AppTestHarnessHandle | undefined

    function BesideList() {
      const list = useResourceList(customers)
      return <span data-testid="beside-rows">{list.rows.length}</span>
    }

    render(
      <>
        <DataLayer client={beside} app={defineApp()} user={{ id: 1, name: "Ana" }}>
          <BesideList />
        </DataLayer>
        <AppTestHarness onHandle={(next) => (handle = next)}>
          <StandaloneScreen />
        </AppTestHarness>
      </>,
    )

    expect(handle?.layers()).toBe(1)
    expect(handle?.activeControllers()).toBe(1)
    await act(async () => {
      await handle?.settled()
    })
    expect(screen.getByTestId("beside-rows").textContent).toBe("25")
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
