import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Browser } from "playwright"
import { afterEach, describe, expect, test, vi } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
import type { HarnessPageCall } from "../../src/testing/browser-harness.ts"
import {
  assertReportOk,
  createE2E,
  formatReport,
  fsBaselines,
  playwrightTabOpener,
} from "../../src/testing/e2e-helpers.ts"
import type { SuitePage } from "../../src/testing/e2e-suite.ts"
import { PngDiffKind } from "../../src/testing/png-diff.ts"
import { appearanceVariants, VisualMode, VisualOutcome } from "../../src/testing/visual-matrix.ts"

// Spec: structural assignability check — a real Playwright Browser must work with zero casts.
const acceptRealBrowser = (browser: Browser) =>
  playwrightTabOpener(browser, {
    origin: "http://localhost:3000",
    route: "/customers",
    cookies: [{ name: "session", value: "1", url: "http://localhost:3000" }],
    locale: "es-ES",
    deviceScaleFactor: 2,
    disableEventSource: true,
  })

afterEach(() => {
  Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
})

function mockPage() {
  const send = vi.fn(() => Promise.resolve({ data: Buffer.from("FAKEPNG").toString("base64") }))
  const detach = vi.fn(() => Promise.resolve())
  const newCDPSession = vi.fn(() => Promise.resolve({ send, detach }))
  Reflect.set(globalThis, TEST_HARNESS_KEY, {
    reset: () => Promise.resolve(),
    settled: () => Promise.resolve(),
    epoch: () => 1,
    activeControllers: () => 1,
    layers: () => 1,
    pending: () => [],
  })
  const page: SuitePage & { goto: (url: string) => Promise<void> } = {
    goto: vi.fn(() => Promise.resolve()),
    evaluate: (fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => {
      if (call.kind === "freeze") return Promise.resolve()
      return fn(call)
    },
    context: () => ({ newCDPSession }),
  }
  return page
}

describe("e2e-helpers", () => {
  test("playwrightTabOpener accepts a real Playwright Browser structurally and wires cookies/route", async () => {
    expect(typeof acceptRealBrowser).toBe("function")
    const page = mockPage()
    const addCookies = vi.fn(() => Promise.resolve())
    const addInitScript = vi.fn(() => Promise.resolve())
    const close = vi.fn(() => Promise.resolve())
    const browser = {
      newContext: vi.fn(() =>
        Promise.resolve({ addCookies, addInitScript, newPage: () => Promise.resolve(page), close }),
      ),
    }

    const openTab = playwrightTabOpener(browser, {
      origin: "http://localhost:4000/",
      route: "/orders",
      cookies: [{ name: "sid", value: "abc", url: "http://localhost:4000" }],
      locale: "es-ES",
      deviceScaleFactor: 2,
      disableEventSource: true,
    })

    const tab = await openTab(0)
    expect(addCookies).toHaveBeenCalledTimes(1)
    expect(addInitScript).toHaveBeenCalledTimes(1)
    expect(page.goto).toHaveBeenCalledWith("http://localhost:4000/orders")
    await tab.close()
    expect(close).toHaveBeenCalledTimes(1)
  })

  test("fsBaselines reads missing files as undefined and persists PNG bytes safely", async () => {
    const dir = await mkdtemp(join(tmpdir(), "eskais-baselines-"))
    try {
      const store = fsBaselines(dir)
      expect(await store.read("customers--dark")).toBeUndefined()
      const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
      await store.write("customers--dark", bytes)
      expect(await store.read("customers--dark")).toEqual(bytes)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("formatReport and assertReportOk format flow and visual failures clearly", () => {
    const okVisual = {
      ok: true,
      total: 4,
      passed: 4,
      failed: 0,
      compared: 4,
      updated: 0,
      captured: 0,
      durationMs: 120,
      perStateMs: 30,
      results: [],
      failures: [],
    }
    expect(() => assertReportOk(okVisual)).not.toThrow()
    expect(formatReport(okVisual)).toContain("4/4 passed")

    const badVisual = {
      ...okVisual,
      ok: false,
      passed: 3,
      failed: 1,
      failures: [
        {
          name: "customers--dark",
          screen: "customers",
          variant: "dark",
          bytes: 100,
          durationMs: 15,
          outcome: VisualOutcome.compared,
          diff: {
            kind: PngDiffKind.pixelDiff,
            match: false,
            width: 100,
            height: 100,
            diffPixels: 250,
            totalPixels: 10000,
            diffRatio: 0.025,
          },
        },
      ],
    }
    expect(() => assertReportOk(badVisual)).toThrow(/customers--dark: 2\.500% pixels differ \(250\/10000\)/u)
  })

  test("createE2E unifies Tier 2 flows and Tier 3 visual matrix over one openTab", async () => {
    const e2e = createE2E({
      lanes: 1,
      visualLanes: 1,
      openTab: () => Promise.resolve({ page: mockPage(), close: () => Promise.resolve() }),
      visualMode: VisualMode.update,
    })

    const flowReport = await e2e.assertFlows([
      {
        id: "home",
        route: "/customers",
        run: async ({ harness }) => {
          await harness.settled()
        },
      },
    ])
    expect(flowReport.passed).toBe(1)

    const baselines = new Map<string, Uint8Array>()
    const visualReport = await e2e.assertVisual({
      screens: [{ id: "customers", route: "/customers" }],
      variants: appearanceVariants({ dark: [false, true] }),
      baselines: {
        read: (name) => Promise.resolve(baselines.get(name)),
        write: (name, bytes) => {
          baselines.set(name, bytes)
          return Promise.resolve()
        },
      },
    })
    expect(visualReport.total).toBe(2)
    expect(baselines.size).toBe(2)

    await e2e.close()
  })

  test("playwrightTabOpener merges named profiles, injects initScripts, and rejects unknown profiles", async () => {
    const page = mockPage()
    const addInitScript = vi.fn(() => Promise.resolve())
    const close = vi.fn(() => Promise.resolve())
    const newContext = vi.fn(() => Promise.resolve({ addInitScript, newPage: () => Promise.resolve(page), close }))
    const setup = vi.fn(() => Promise.resolve())
    const baseInit = vi.fn()
    const mobileInit = vi.fn()

    const openTab = playwrightTabOpener(
      { newContext },
      {
        origin: "http://localhost:4000",
        route: "/home",
        viewport: { width: 1440, height: 900 },
        initScripts: [baseInit],
        setup,
        profiles: {
          mobile: {
            route: "/mobile",
            viewport: { width: 390, height: 844 },
            contextOptions: { hasTouch: true, isMobile: true },
            initScripts: [mobileInit],
          },
        },
      },
    )

    const tab = await openTab(0, "mobile")
    expect(newContext).toHaveBeenCalledWith({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    })
    expect(addInitScript).toHaveBeenNthCalledWith(1, baseInit)
    expect(addInitScript).toHaveBeenNthCalledWith(2, mobileInit)
    expect(page.goto).toHaveBeenCalledWith("http://localhost:4000/mobile")
    expect(setup).toHaveBeenCalledWith(page, 0, "mobile")
    await tab.close()

    await expect(openTab(0, "tablet")).rejects.toThrow(/Unknown browser profile "tablet".*Available profiles: mobile/u)
  })
})
