// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, test } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import type { HarnessPageCall } from "../../src/testing/browser-harness.ts"
import { createBrowserSuite, createControllerTestHost, type SuitePage } from "../../src/testing/e2e-suite.ts"
import { backoffice } from "../fixtures.ts"

afterEach(() => {
  Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
})

function fakeSuitePage() {
  const pageErrorListeners = new Set<(arg: never) => void>()
  const consoleListeners = new Set<(arg: never) => void>()
  const resets: (string | undefined)[] = []
  let epoch = 0
  Reflect.set(globalThis, TEST_HARNESS_KEY, {
    reset: (options?: { route?: string }) => {
      epoch += 1
      resets.push(options?.route)
      return Promise.resolve()
    },
    settled: () => Promise.resolve(),
    epoch: () => epoch,
    activeControllers: () => 1,
    layers: () => 1,
    pending: () => [],
  })
  function on(event: "pageerror", listener: (error: Error) => void): void
  function on(event: "console", listener: (message: { type: () => string; text: () => string }) => void): void
  function on(event: "pageerror" | "console", listener: (arg: never) => void): void {
    if (event === "pageerror") pageErrorListeners.add(listener)
    else consoleListeners.add(listener)
  }
  function off(event: "pageerror", listener: (error: Error) => void): void
  function off(event: "console", listener: (message: { type: () => string; text: () => string }) => void): void
  function off(event: "pageerror" | "console", listener: (arg: never) => void): void {
    if (event === "pageerror") pageErrorListeners.delete(listener)
    else consoleListeners.delete(listener)
  }
  const page: SuitePage & {
    emitPageError: (error: Error) => void
    resets: () => readonly (string | undefined)[]
  } = {
    on,
    off,
    emitPageError: (error) => {
      for (const listener of pageErrorListeners) Reflect.apply(listener, undefined, [error])
    },
    resets: () => resets,
    evaluate: (fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => {
      if (call.kind === "freeze") return Promise.resolve()
      return fn(call)
    },
  }
  return page
}

describe("createControllerTestHost", () => {
  test("manages scope + QueryClient reset, settled and leak checks in pure Node", async () => {
    expect(typeof document).toBe("undefined")
    const { customers } = backoffice({ count: 12 })
    let resetHookCalls = 0
    const host = createControllerTestHost({
      client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      onReset: () => {
        resetHookCalls += 1
      },
    })

    const list = host.use(createResourceList(customers, { client: host.client }))
    await host.settled()
    expect(list.getState().rows).toHaveLength(12)

    list.setState({ size: 5, page: 2 })
    await host.settled()
    expect(list.getState().rows).toHaveLength(5)

    await host.reset()
    expect(resetHookCalls).toBe(1)
    expect(list.getState().state.page).toBe(1)

    expect(() => host.assertNoLeaks()).toThrow(/leaked 1 active controller/u)
    host.dispose()
    expect(() => host.assertNoLeaks()).not.toThrow()
  })
})

describe("createBrowserSuite", () => {
  test("runs flows across pooled reused tabs, resets atomically and fails on uncaught pageerror", async () => {
    const pages: ReturnType<typeof fakeSuitePage>[] = []
    let closedTabs = 0

    const suite = createBrowserSuite({
      lanes: 2,
      openTab: () => {
        const page = fakeSuitePage()
        pages.push(page)
        return Promise.resolve({
          page,
          close: () => {
            closedTabs += 1
            return Promise.resolve()
          },
        })
      },
    })

    const report = await suite.runAll([
      {
        id: "ok-1",
        route: "/customers",
        run: async ({ harness }) => {
          const status = await harness.status()
          expect(status.activeControllers).toBe(1)
        },
      },
      {
        id: "ok-2",
        route: "/orders",
        run: async ({ harness }) => {
          await harness.settled()
        },
      },
      {
        id: "pageerror-flow",
        route: "/dashboard",
        run: ({ page }) => {
          page.emitPageError(new Error("Unhandled rejection"))
          return Promise.resolve()
        },
      },
    ])

    expect(pages).toHaveLength(2)
    expect(report.total).toBe(3)
    expect(report.passed).toBe(2)
    expect(report.failed).toBe(1)
    expect(report.ok).toBe(false)
    expect(report.failures[0]?.id).toBe("pageerror-flow")
    expect(report.failures[0]?.pageErrors).toEqual(["Unhandled rejection"])

    const single = await suite.run({
      id: "single-run",
      route: "/products",
      run: async ({ harness }) => {
        expect((await harness.status()).epoch).toBeGreaterThan(0)
      },
    })
    expect(single.ok).toBe(true)

    await suite.close()
    expect(closedTabs).toBe(2)
    await expect(suite.run({ id: "after-close", run: () => Promise.resolve() })).rejects.toThrow(/already closed/u)
  })

  test("freezes CSS animations by default once per pooled tab, allows opt-out, and merges resetDefaults", async () => {
    const resetCalls: Record<string, unknown>[] = []
    const evaluateCalls: string[] = []
    Reflect.set(globalThis, TEST_HARNESS_KEY, {
      reset: (options?: Record<string, unknown>) => {
        resetCalls.push(options ?? {})
        return Promise.resolve()
      },
      settled: () => Promise.resolve(),
      epoch: () => 1,
      activeControllers: () => 1,
      layers: () => 1,
      pending: () => [],
    })

    const page: SuitePage = {
      evaluate: (fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => {
        evaluateCalls.push(call.kind)
        if (call.kind === "freeze") return Promise.resolve()
        return fn(call)
      },
    }

    const suite = createBrowserSuite({
      lanes: 1,
      resetDefaults: { remount: false },
      openTab: () => Promise.resolve({ page, close: () => Promise.resolve() }),
    })

    const report = await suite.runAll([
      { id: "a", route: "/a", run: () => Promise.resolve() },
      { id: "b", route: "/b", reset: { remount: true }, run: () => Promise.resolve() },
    ])

    expect(report.ok).toBe(true)
    expect(evaluateCalls.filter((kind) => kind === "freeze")).toHaveLength(1)
    expect(resetCalls[0]).toMatchObject({ remount: false, route: "/a" })
    expect(resetCalls[1]).toMatchObject({ remount: true, route: "/b" })
    await suite.close()

    evaluateCalls.length = 0
    const optOut = createBrowserSuite({
      lanes: 1,
      freezeAnimations: false,
      openTab: () => Promise.resolve({ page, close: () => Promise.resolve() }),
    })
    await optOut.run({ id: "c", route: "/c", run: () => Promise.resolve() })
    expect(evaluateCalls.filter((kind) => kind === "freeze")).toHaveLength(0)
    await optOut.close()
  })

  test("pools tabs per named profile, enforces lanes cap, and supports requireHarness: false", async () => {
    const opened: { lane: number; profile: string | undefined }[] = []
    let closedTabs = 0
    let active = 0
    let maxActive = 0

    const suite = createBrowserSuite({
      lanes: 2,
      requireHarness: false,
      openTab: (lane, profile) => {
        opened.push({ lane, profile })
        const page: SuitePage = {
          evaluate: (_fn, call) => {
            if (call.kind === "freeze") return Promise.resolve()
            return Promise.reject(new Error(`Unexpected harness call: ${call.kind}`))
          },
        }
        return Promise.resolve({
          page,
          close: () => {
            closedTabs += 1
            return Promise.resolve()
          },
        })
      },
    })

    const seenProfiles: Record<string, string | undefined> = {}
    const report = await suite.runAll([
      {
        id: "desktop-1",
        run: async ({ profile }) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await Promise.resolve()
          seenProfiles["desktop-1"] = profile
          active -= 1
        },
      },
      {
        id: "mobile-1",
        profile: "mobile",
        run: async ({ profile }) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await Promise.resolve()
          seenProfiles["mobile-1"] = profile
          active -= 1
        },
      },
      {
        id: "mobile-2",
        profile: "mobile",
        run: async ({ profile }) => {
          active += 1
          maxActive = Math.max(maxActive, active)
          await Promise.resolve()
          seenProfiles["mobile-2"] = profile
          active -= 1
        },
      },
    ])

    expect(report.ok).toBe(true)
    expect(report.passed).toBe(3)
    expect(maxActive).toBeLessThanOrEqual(2)
    expect(seenProfiles).toEqual({ "desktop-1": undefined, "mobile-1": "mobile", "mobile-2": "mobile" })
    expect(opened).toEqual([
      { lane: 0, profile: undefined },
      { lane: 0, profile: "mobile" },
    ])

    await suite.close()
    expect(closedTabs).toBe(2)
  })

  test("never gives one tab to two flows at once: run and runAll queue for it", async () => {
    let opened = 0
    const busy = new Map<number, number>()
    let overlap = 0
    const suite = createBrowserSuite<SuitePage & { id: number }>({
      requireHarness: false,
      lanes: 1,
      openTab: () => {
        opened += 1
        return Promise.resolve({
          page: { id: opened, evaluate: () => Promise.resolve(null) },
          close: () => Promise.resolve(),
        })
      },
    })
    const order: string[] = []
    const enter = (id: number) => {
      const now = (busy.get(id) ?? 0) + 1
      busy.set(id, now)
      if (now > 1) overlap += 1
    }
    const leave = (id: number) => {
      busy.set(id, (busy.get(id) ?? 1) - 1)
    }
    const gate = Promise.withResolvers<void>()
    const entered = Promise.withResolvers<void>()
    const held = suite.run({
      id: "A",
      run: async ({ page }) => {
        enter(page.id)
        entered.resolve()
        await gate.promise
        order.push("A")
        leave(page.id)
      },
    })
    await entered.promise
    const queued = suite.runAll([
      {
        id: "B",
        run: ({ page }) => {
          enter(page.id)
          order.push("B")
          leave(page.id)
          return Promise.resolve()
        },
      },
    ])
    const alsoQueued = suite.run({
      id: "C",
      run: ({ page }) => {
        enter(page.id)
        order.push("C")
        leave(page.id)
        return Promise.resolve()
      },
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toEqual([])
    gate.resolve()
    const [first, report, third] = await Promise.all([held, queued, alsoQueued])
    expect([first.ok, report.ok, third.ok]).toEqual([true, true, true])
    expect(order).toEqual(["A", "B", "C"])
    expect(overlap).toBe(0)
    expect(opened).toBe(1)
    await suite.close()
  })

  test("closes a tab whose harness never got ready, and rejects flows still queued on close", async () => {
    let closed = 0
    const failing = createBrowserSuite({
      openTab: () =>
        Promise.resolve({
          page: { evaluate: () => Promise.reject(new Error("ready failed")) },
          close: () => {
            closed += 1
            return Promise.resolve()
          },
        }),
    })
    await expect(failing.run({ id: "never", run: () => Promise.resolve() })).rejects.toThrow("ready failed")
    expect(closed).toBe(1)
    await failing.close()
    expect(closed).toBe(1)

    const gate = Promise.withResolvers<void>()
    const entered = Promise.withResolvers<void>()
    const suite = createBrowserSuite({
      requireHarness: false,
      openTab: () =>
        Promise.resolve({ page: { evaluate: () => Promise.resolve(null) }, close: () => Promise.resolve() }),
    })
    const held = suite.run({
      id: "held",
      run: async () => {
        entered.resolve()
        await gate.promise
      },
    })
    await entered.promise
    const waiting = suite.run({ id: "waiting", run: () => Promise.resolve() })
    await suite.close()
    await expect(waiting).rejects.toThrow(/closed/u)
    gate.resolve()
    await held
  })
})
