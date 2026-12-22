import type { Page } from "playwright"
import { afterEach, describe, expect, test, vi } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
import {
  browserHarness,
  CaptureFormat,
  type HarnessPage,
  type HarnessPageCall,
} from "../../src/testing/browser-harness.ts"

afterEach(() => {
  Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
  document.documentElement.removeAttribute("data-theme")
  document.documentElement.removeAttribute("data-density")
  document.documentElement.removeAttribute("data-radius")
  document.documentElement.removeAttribute("data-elevation")
  document.documentElement.classList.remove("dark")
})

function mockPage() {
  const send = vi.fn(() => Promise.resolve({ data: btoa("PNGDATA") }))
  const detach = vi.fn(() => Promise.resolve())
  const newCDPSession = vi.fn(() => Promise.resolve({ send, detach }))
  const page: HarnessPage = {
    evaluate: (fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => fn(call),
    context: () => ({ newCDPSession }),
  }
  return { page, send, detach, newCDPSession }
}

const acceptPlaywrightPage = (playwrightPage: Page) => browserHarness(playwrightPage)

describe("browserHarness", () => {
  test("accepts a real Playwright Page structurally", () => {
    expect(typeof acceptPlaywrightPage).toBe("function")
  })

  test("drives reset, settled, status, in-place appearance and fast CDP captures", async () => {
    const reset = vi.fn(() => Promise.resolve())
    const settled = vi.fn(() => Promise.resolve())
    Reflect.set(globalThis, TEST_HARNESS_KEY, {
      reset,
      settled,
      epoch: () => 3,
      activeControllers: () => 2,
      layers: () => 1,
      pending: () => [],
    })

    const { page, send, detach, newCDPSession } = mockPage()
    const harness = browserHarness(page)

    await harness.reset({ route: "/customers" })
    expect(reset).toHaveBeenCalledWith({ route: "/customers" })

    await harness.settled({ timeoutMs: 2000 })
    expect(settled).toHaveBeenCalledWith({ timeoutMs: 2000 })

    expect(await harness.status()).toEqual({ epoch: 3, activeControllers: 2, layers: 1, pending: [] })

    await harness.setAppearance({ theme: "glass", density: "compact", radius: "sm", elevation: "flat", dark: true })
    expect(document.documentElement.getAttribute("data-theme")).toBe("glass")
    expect(document.documentElement.getAttribute("data-density")).toBe("compact")
    expect(document.documentElement.getAttribute("data-radius")).toBe("sm")
    expect(document.documentElement.getAttribute("data-elevation")).toBe("flat")
    expect(document.documentElement.classList.contains("dark")).toBe(true)

    await harness.setAppearance({ theme: null, dark: false })
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false)
    expect(document.documentElement.classList.contains("dark")).toBe(false)

    const bytes = await harness.capture({ waitFrame: false })
    expect(new TextDecoder().decode(bytes)).toBe("PNGDATA")
    expect(send).toHaveBeenCalledWith("Page.captureScreenshot", { format: CaptureFormat.png, optimizeForSpeed: true })
    expect(newCDPSession).toHaveBeenCalledTimes(1)

    await harness.capture({ format: CaptureFormat.jpeg, quality: 80, waitFrame: false })
    expect(send).toHaveBeenCalledWith("Page.captureScreenshot", { format: CaptureFormat.jpeg, quality: 80 })
    expect(newCDPSession).toHaveBeenCalledTimes(1)

    await harness.close()
    expect(detach).toHaveBeenCalledTimes(1)
  })

  test("waits for animation frames and settles finite animations without fixed sleeps", async () => {
    let rafCalls = 0
    const origRaf = globalThis.requestAnimationFrame
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      rafCalls += 1
      callback(0)
      return rafCalls
    }

    const finishFinite = vi.fn()
    const finishInfinite = vi.fn()
    let finiteDone = false
    let resolveFinite: (() => void) | undefined
    const finiteAnim = {
      playState: "running",
      effect: { getComputedTiming: () => ({ endTime: 250 }) },
      finish: () => {
        finishFinite()
        finiteDone = true
      },
      get finished() {
        return new Promise<void>((resolve) => {
          resolveFinite = () => {
            finiteDone = true
            resolve()
          }
          queueMicrotask(() => resolveFinite?.())
        })
      },
    }
    const infiniteAnim = {
      playState: "running",
      effect: { getComputedTiming: () => ({ endTime: Number.POSITIVE_INFINITY }) },
      finish: finishInfinite,
      finished: new Promise(() => undefined),
    }
    const origGetAnimations = document.getAnimations
    Object.defineProperty(document, "getAnimations", {
      configurable: true,
      value: () => (finiteDone ? [infiniteAnim] : [finiteAnim, infiniteAnim]),
    })

    try {
      const { page } = mockPage()
      const harness = browserHarness(page)

      await harness.nextFrame(3)
      expect(rafCalls).toBe(3)

      rafCalls = 0
      await harness.settleAnimations({ finish: true, fonts: false, frames: 2 })
      expect(finishFinite).toHaveBeenCalledTimes(1)
      expect(finishInfinite).not.toHaveBeenCalled()
      expect(rafCalls).toBe(2)

      finiteDone = false
      rafCalls = 0
      await harness.settleAnimations({ fonts: false, frames: 1 })
      expect(finiteDone).toBe(true)
      expect(rafCalls).toBe(1)
    } finally {
      globalThis.requestAnimationFrame = origRaf
      Object.defineProperty(document, "getAnimations", { configurable: true, value: origGetAnimations })
    }
  })
})
