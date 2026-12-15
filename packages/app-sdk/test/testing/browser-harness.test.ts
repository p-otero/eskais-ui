import type { Page } from "playwright"
import { afterEach, describe, expect, test, vi } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/react/index.ts"
import { browserHarness, CaptureFormat, type HarnessPage, type HarnessPageCall } from "../../src/testing/index.ts"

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
    })

    const { page, send, detach, newCDPSession } = mockPage()
    const harness = browserHarness(page)

    await harness.reset({ route: "/customers" })
    expect(reset).toHaveBeenCalledWith({ route: "/customers" })

    await harness.settled({ timeoutMs: 2000 })
    expect(settled).toHaveBeenCalledWith({ timeoutMs: 2000 })

    expect(await harness.status()).toEqual({ epoch: 3, activeControllers: 2 })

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
})
