// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { afterEach, describe, expect, test } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
import { createResourceList } from "../../src/react/index.ts"
import {
  createBrowserSuite,
  createControllerTestHost,
  type HarnessPageCall,
  type SuitePage,
} from "../../src/testing/index.ts"
import { backoffice } from "../fixtures.ts"

afterEach(() => {
  Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
})

function fakeSuitePage() {
  const listeners = new Map<string, Set<(arg: unknown) => void>>()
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
  })
  const page: SuitePage & {
    emit: (event: string, arg: unknown) => void
    resets: () => readonly (string | undefined)[]
  } = {
    on: (event, listener) => {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
    },
    off: (event, listener) => {
      listeners.get(event)?.delete(listener)
    },
    emit: (event, arg) => {
      for (const listener of listeners.get(event) ?? []) listener(arg)
    },
    resets: () => resets,
    evaluate: (fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => fn(call),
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
          page.emit("pageerror", new Error("Unhandled rejection"))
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
})
