import type { PendingWork } from "../controller/settle.ts"
import {
  TEST_HARNESS_KEY,
  TEST_HARNESS_READY_EVENT,
  type TestResetOptions,
  type TestSettledOptions,
} from "../controller/harness-types.ts"
import { JobState } from "../core/constants.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"

export type HarnessCdpSession = {
  send: (
    method: "Page.captureScreenshot",
    params?: { format?: CaptureFormat; quality?: number; optimizeForSpeed?: boolean },
  ) => Promise<unknown>
  detach?: (() => Promise<void>) | undefined
}

export type HarnessPageCall =
  | { kind: "ready"; global: string; event: string; timeoutMs: number }
  | { kind: "reset"; global: string; options: TestResetOptions }
  | { kind: "settled"; global: string; options: TestSettledOptions }
  | { kind: "inspect"; global: string }
  | { kind: "appearance"; appearance: BrowserAppearance }
  | { kind: "freeze"; enabled: boolean }
  | { kind: "frame"; count: number }
  | { kind: "settleAnimations"; finish: boolean; fonts: boolean; frames: number; runningState: string }

/** The part of a Playwright `Page` `browserHarness` uses. */
export type HarnessPage = {
  evaluate: (pageFunction: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => Promise<unknown>
  context?: (() => { newCDPSession: (page: never) => Promise<HarnessCdpSession> }) | undefined
}

export type BrowserAppearance = {
  /** `data-theme` on `<html>` (`"glass"`, `"liquid"`, `"compact"`, or `null` to remove). */
  theme?: string | null | undefined
  /** `data-density` on `<html>` (`"compact"`, `"default"`, or `null` to remove). */
  density?: string | null | undefined
  /** `data-radius` on `<html>` (`"none"`, `"sm"`, `"md"`, `"lg"`, `"full"`, or `null` to remove). */
  radius?: string | null | undefined
  /** `data-elevation` on `<html>` (`"flat"`, or `null` to remove). */
  elevation?: string | null | undefined
  /** Toggles the `dark` class on `<html>`. */
  dark?: boolean | undefined
}

export const CaptureFormat = { png: "png", jpeg: "jpeg" } as const
export type CaptureFormat = (typeof CaptureFormat)[keyof typeof CaptureFormat]

export type FastCaptureOptions = {
  /** Image format: `CaptureFormat.png` (default) or `CaptureFormat.jpeg`. */
  format?: CaptureFormat | undefined
  /** JPEG quality `0–100` (ignored for PNG). */
  quality?: number | undefined
  /** Wait for one animation frame before capturing so layout and styles have painted (default `true`). */
  waitFrame?: boolean | undefined
}

export type SettleAnimationsOptions = {
  /** Immediately finish running finite CSS transitions and WAAPI animations instead of waiting (default `false`). */
  finish?: boolean | undefined
  /** Wait for `document.fonts.ready` before painting the settled frames (default `true`). */
  fonts?: boolean | undefined
  /** Number of animation frames to wait after animations settle (default `2`). */
  frames?: number | undefined
}

export type BrowserHarnessStatus = {
  epoch: number
  activeControllers: number
  /** How many `DataLayer`s the harness observes; `0` means `settled()` and `reset()` reach no controller or cache. */
  layers: number
  /** What the observed controllers, queries, mutations and transitions still wait for. */
  pending: readonly PendingWork[]
}

export type BrowserHarnessOptions = {
  /** Global holding the app's `AppTestHarness` handle (defaults to `__eskaisTestHarness`). */
  readonly global?: string | undefined
  /** Optional pre-opened CDP session for fast viewport captures. */
  readonly cdp?: HarnessCdpSession | undefined
}

export type BrowserHarness = {
  /** Waits until `<AppTestHarness>` has hydrated and attached to the page (no React internals, no polling). */
  ready: (options?: TestSettledOptions) => Promise<void>
  /** Atomically resets the app inside the reused tab via `<AppTestHarness>`. */
  reset: (options?: TestResetOptions) => Promise<void>
  /** Waits for controllers, TanStack Query and finite UI SDK transitions without fixed sleeps. */
  settled: (options?: TestSettledOptions) => Promise<void>
  /** Switches appearance attributes (`data-theme`, `data-density`, `data-radius`, `data-elevation`, `dark`) on `<html>` without reloading. */
  setAppearance: (appearance: BrowserAppearance) => Promise<void>
  /** Freezes or restores CSS transitions and animations for deterministic pixel captures without waiting. */
  setAnimationsFrozen: (frozen: boolean) => Promise<void>
  /** Waits for one or more browser animation frames (`requestAnimationFrame`), replacing fixed sleeps. */
  nextFrame: (count?: number) => Promise<void>
  /** Waits for (or finishes) running finite CSS/WAAPI animations, optional web fonts, and settled frames. */
  settleAnimations: (options?: SettleAnimationsOptions) => Promise<void>
  /** Captures the viewport via CDP `Page.captureScreenshot` with `optimizeForSpeed` for PNGs. */
  capture: (options?: FastCaptureOptions) => Promise<Uint8Array>
  /** Reads the remount epoch, live controllers, observed `DataLayer`s and pending work from `<AppTestHarness>`. */
  status: () => Promise<BrowserHarnessStatus>
  /** Detaches the CDP session opened by `capture()`, if any. */
  close: () => Promise<void>
}

// Spec: runs serialized inside the browser page, so it cannot reference outer helpers or imports.
async function runInPage(call: HarnessPageCall): Promise<unknown> {
  if (call.kind === "ready") {
    if (Reflect.get(globalThis, call.global) !== undefined) return null
    await new Promise<void>((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        globalThis.removeEventListener(call.event, onReady)
      }
      const onReady = () => {
        if (Reflect.get(globalThis, call.global) !== undefined) {
          done()
          resolve()
        }
      }
      const timer = setTimeout(() => {
        done()
        reject(
          new Error(
            `Timed out waiting for window.${call.global}: mount <AppTestHarness> under <DataLayer> before driving the page.`,
          ),
        )
      }, call.timeoutMs)
      globalThis.addEventListener(call.event, onReady)
      onReady()
    })
    return null
  }
  if (call.kind === "freeze") {
    const id = "eskais-test-harness-freeze-animations"
    const existing = document.getElementById(id)
    if (call.enabled) {
      if (existing === null) {
        const style = document.createElement("style")
        style.id = id
        style.textContent =
          "*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; caret-color: transparent !important; }"
        document.head.append(style)
      }
    } else {
      existing?.remove()
    }
    return null
  }
  if (call.kind === "frame") {
    await new Promise<void>((resolve) => {
      let left = Math.max(1, Math.floor(call.count))
      const tick = () => {
        left -= 1
        if (left <= 0) resolve()
        else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    return null
  }
  if (call.kind === "settleAnimations") {
    const getAnimations: unknown = Reflect.get(document, "getAnimations")
    // oxlint-disable-next-line unicorn/no-instanceof-builtins -- runs serialized in the page realm without outer guards
    if (getAnimations instanceof Function) {
      if (call.finish) {
        for (const animation of document.getAnimations()) {
          if (
            animation.playState === call.runningState &&
            Number.isFinite(animation.effect?.getComputedTiming().endTime)
          ) {
            animation.finish()
          }
        }
      } else {
        const awaitPass = async (remaining: number): Promise<void> => {
          if (remaining <= 0) return
          const running = document
            .getAnimations()
            .filter(
              (animation) =>
                animation.playState === call.runningState &&
                Number.isFinite(animation.effect?.getComputedTiming().endTime),
            )
          if (running.length === 0) return
          await Promise.allSettled(running.map((animation) => animation.finished))
          await awaitPass(remaining - 1)
        }
        await awaitPass(8)
      }
    }
    if (call.fonts && document.fonts !== undefined) {
      await document.fonts.ready
    }
    const total = Math.max(0, Math.floor(call.frames))
    if (total > 0) {
      await new Promise<void>((resolve) => {
        let left = total
        const tick = () => {
          left -= 1
          if (left <= 0) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    }
    return null
  }
  if (call.kind === "appearance") {
    const root = document.documentElement
    const entries: [string, string | null | undefined][] = [
      ["data-theme", call.appearance.theme],
      ["data-density", call.appearance.density],
      ["data-radius", call.appearance.radius],
      ["data-elevation", call.appearance.elevation],
    ]
    for (const [attr, value] of entries) {
      if (value === null) root.removeAttribute(attr)
      else if (value !== undefined) root.setAttribute(attr, value)
    }
    if (call.appearance.dark !== undefined) {
      root.classList.toggle("dark", call.appearance.dark)
    }
    return null
  }

  const handle: unknown = Reflect.get(globalThis, call.global)
  if (handle === null || handle === undefined) {
    throw new Error(
      `window.${call.global} is missing: mount <AppTestHarness> under <DataLayer> before driving the page.`,
    )
  }
  if (call.kind === "inspect") {
    const readers = ["epoch", "activeControllers", "layers", "pending"].map((name) => {
      const reader: unknown = Reflect.get(Object(handle), name)
      // oxlint-disable-next-line unicorn/no-instanceof-builtins -- runs serialized in the page realm without outer guards
      if (!(reader instanceof Function)) throw new Error(`window.${call.global} is missing ${name}().`)
      return [name, Reflect.apply(reader, handle, [])] as const
    })
    return Object.fromEntries(readers)
  }
  const method: unknown = Reflect.get(Object(handle), call.kind)
  // oxlint-disable-next-line unicorn/no-instanceof-builtins -- runs serialized in the page realm without outer guards
  if (!(method instanceof Function)) {
    throw new Error(`window.${call.global} has no ${call.kind}().`)
  }
  await Reflect.apply(method, handle, [call.options])
  return null
}

function decodeBase64(encoded: string): Uint8Array {
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

function isStatus(value: unknown): value is BrowserHarnessStatus {
  return (
    isRecord(value) &&
    isNumber(value.epoch) &&
    isNumber(value.activeControllers) &&
    isNumber(value.layers) &&
    Array.isArray(value.pending)
  )
}

/**
 * Drives an app's `<AppTestHarness>` from a Playwright page on a reused tab: atomic `reset()`, deterministic
 * `settled()`, in-place appearance switches and fast CDP viewport captures.
 */
export function browserHarness(page: HarnessPage, options: BrowserHarnessOptions = {}): BrowserHarness {
  const globalName = options.global ?? TEST_HARNESS_KEY
  let session: HarnessCdpSession | undefined = options.cdp
  let ownsSession = false

  async function ensureCdp(): Promise<HarnessCdpSession> {
    if (session !== undefined) return session
    const context = page.context?.()
    if (context === undefined) {
      throw new TypeError(
        "browserHarness.capture() needs a Playwright Page with page.context().newCDPSession() or options.cdp.",
      )
    }
    // Workaround: Playwright's `newCDPSession` narrows its parameter to `Page`, so call through `Reflect.apply`.
    const opened: unknown = await Reflect.apply(context.newCDPSession, context, [page])
    if (!isRecord(opened) || !isFunction(opened.send)) {
      throw new TypeError("page.context().newCDPSession() did not return a CDP session.")
    }
    const sendFn = opened.send
    const detachFn = isFunction(opened.detach) ? opened.detach : undefined
    session = {
      send: async (method, params) => {
        const answer: unknown = await Reflect.apply(sendFn, opened, params === undefined ? [method] : [method, params])
        return answer
      },
      detach:
        detachFn === undefined
          ? undefined
          : async () => {
              await Reflect.apply(detachFn, opened, [])
            },
    }
    ownsSession = true
    return session
  }

  return {
    async ready(readyOptions = {}) {
      await page.evaluate(runInPage, {
        kind: "ready",
        global: globalName,
        event: TEST_HARNESS_READY_EVENT,
        timeoutMs: readyOptions.timeoutMs ?? 10_000,
      })
    },
    async reset(resetOptions = {}) {
      await page.evaluate(runInPage, { kind: "reset", global: globalName, options: resetOptions })
    },
    async settled(settledOptions = {}) {
      await page.evaluate(runInPage, { kind: "settled", global: globalName, options: settledOptions })
    },
    async setAppearance(appearance) {
      await page.evaluate(runInPage, { kind: "appearance", appearance })
    },
    async setAnimationsFrozen(frozen) {
      await page.evaluate(runInPage, { kind: "freeze", enabled: frozen })
    },
    async nextFrame(count = 1) {
      await page.evaluate(runInPage, { kind: "frame", count })
    },
    async settleAnimations(settleOptions = {}) {
      await page.evaluate(runInPage, {
        kind: "settleAnimations",
        finish: settleOptions.finish === true,
        fonts: settleOptions.fonts !== false,
        frames: settleOptions.frames ?? 2,
        runningState: JobState.running,
      })
    },
    async capture(captureOptions = {}) {
      if (captureOptions.waitFrame !== false) {
        await page.evaluate(runInPage, { kind: "frame", count: 1 })
      }
      const cdp = await ensureCdp()
      const format = captureOptions.format ?? CaptureFormat.png
      const params: { format: CaptureFormat; quality?: number; optimizeForSpeed?: boolean } =
        format === CaptureFormat.jpeg
          ? {
              format: CaptureFormat.jpeg,
              ...(captureOptions.quality === undefined ? {} : { quality: captureOptions.quality }),
            }
          : { format: CaptureFormat.png, optimizeForSpeed: true }
      const answer = await cdp.send("Page.captureScreenshot", params)
      if (!isRecord(answer) || !isString(answer.data)) {
        throw new TypeError("CDP Page.captureScreenshot returned no base64 data.")
      }
      return decodeBase64(answer.data)
    },
    async status() {
      const result = await page.evaluate(runInPage, { kind: "inspect", global: globalName })
      if (!isStatus(result)) {
        throw new TypeError(
          `AppTestHarness status returned ${JSON.stringify(result)}, not { epoch, activeControllers, layers, pending }.`,
        )
      }
      return result
    },
    async close() {
      if (ownsSession && session?.detach !== undefined) {
        await session.detach()
      }
      session = undefined
      ownsSession = false
    },
  }
}
