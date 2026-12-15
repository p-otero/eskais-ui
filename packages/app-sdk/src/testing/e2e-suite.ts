import { createControllerScope, type Controller, type ControllerScope } from "../controller/controller.ts"
import type { TestResetOptions } from "../controller/harness-types.ts"
import { ActionStatus } from "../core/constants.ts"
import { isFunction } from "../core/guards.ts"
import { browserHarness, type BrowserHarness, type BrowserHarnessOptions, type HarnessPage } from "./browser-harness.ts"

/** Minimal QueryClient-shaped interface accepted by `createControllerTestHost` without importing TanStack Query. */
export type TestQueryClientLike = {
  clear?: (() => void) | undefined
  cancelQueries?: (() => Promise<void>) | undefined
  getQueryCache?: (() => { getAll: () => readonly { getObserversCount: () => number }[] }) | undefined
}

export type ControllerTestHostOptions<Client extends TestQueryClientLike | undefined = undefined> = {
  /** Optional `QueryClient` cleared on `reset()` and checked for leaked observers on `assertNoLeaks()`. */
  client?: Client
  /** Extra cleanup run during `reset()` (e.g. reseeding an in-memory service). */
  onReset?: (() => void | Promise<void>) | undefined
}

export type ControllerTestHost<Client extends TestQueryClientLike | undefined = undefined> = {
  readonly client: Client
  readonly scope: ControllerScope
  /** Registers a controller in `scope` and returns it for concise test setup. */
  use: <C extends Controller<unknown, Record<string, unknown>>>(controller: C) => C
  /** Waits until every controller in `scope` is settled. */
  settled: () => Promise<void>
  /** Resets every controller in `scope`, clears `client` if present, runs `onReset`, and waits to settle. */
  reset: () => Promise<void>
  /** Disposes every controller in `scope` and clears `client` if present. */
  dispose: () => void
  /** Throws when any controller remains registered or any `QueryCache` entry still has active observers. */
  assertNoLeaks: () => void
}

/**
 * Tier 1 (pure Node) test host for `defineController` and `create*` controllers: owns a `ControllerScope`, clears an
 * optional `QueryClient` on `reset()`, waits via `settled()`, and checks for leaked observers on `assertNoLeaks()`.
 */
export function createControllerTestHost<Client extends TestQueryClientLike>(
  options: ControllerTestHostOptions<Client> & { client: Client },
): ControllerTestHost<Client>
export function createControllerTestHost(options?: ControllerTestHostOptions<undefined>): ControllerTestHost<undefined>
export function createControllerTestHost<Client extends TestQueryClientLike | undefined = undefined>(
  options: ControllerTestHostOptions<Client> = {},
): ControllerTestHost<Client | undefined> {
  const scope = createControllerScope()
  const client = options.client
  const { onReset } = options

  const use = <C extends Controller<unknown, Record<string, unknown>>>(controller: C): C => {
    scope.register(controller)
    return controller
  }

  const settled = (): Promise<void> => scope.settled()

  const reset = async (): Promise<void> => {
    if (client && isFunction(client.cancelQueries)) await client.cancelQueries()
    scope.reset()
    if (client && isFunction(client.clear)) client.clear()
    await onReset?.()
    await scope.settled()
  }

  const dispose = (): void => {
    scope.dispose()
    if (client && isFunction(client.clear)) client.clear()
  }

  const assertNoLeaks = (): void => {
    const activeControllers = scope.size()
    if (activeControllers > 0) {
      throw new Error(`ControllerTestHost leaked ${String(activeControllers)} active controller(s).`)
    }
    if (client && isFunction(client.getQueryCache)) {
      const leakedObservers = client
        .getQueryCache()
        .getAll()
        .reduce((sum, entry) => sum + entry.getObserversCount(), 0)
      if (leakedObservers > 0) {
        throw new Error(`ControllerTestHost leaked ${String(leakedObservers)} active QueryObserver(s).`)
      }
    }
  }

  return { client, scope, use, settled, reset, dispose, assertNoLeaks }
}

/** Console message shape emitted by Playwright `page.on("console", ...)`, typed structurally with zero dependency. */
export type SuiteConsoleMessage = {
  type: () => string
  text: () => string
}

/** Structural overload matching Playwright `Page.on` / `Page.off` for `"pageerror"` and `"console"` events. */
export type SuitePageListener = {
  (event: "pageerror", listener: (error: Error) => void): unknown
  (event: "console", listener: (message: SuiteConsoleMessage) => void): unknown
}

/** `HarnessPage` with optional Playwright-compatible event listeners for automatic pageerror/console capture. */
export type SuitePage = HarnessPage & {
  on?: SuitePageListener | undefined
  off?: SuitePageListener | undefined
}

export type BrowserSuiteTabHandle<P extends SuitePage = SuitePage> = {
  page: P
  close: () => Promise<void>
}

export type BrowserFlowContext<P extends SuitePage = SuitePage> = {
  page: P
  harness: BrowserHarness
  lane: number
}

export type BrowserFlow<P extends SuitePage = SuitePage> = {
  /** Stable identifier reported in results and failures. */
  id: string
  /** Optional route passed to atomic `harness.reset({ route })` before running the flow. */
  route?: string | undefined
  /** Extra reset options merged with `route` (e.g. `storage: false` or `appearance`). */
  reset?: TestResetOptions | undefined
  /** Set `false` to skip the automatic pre-flow `harness.reset()`. Default `true`. */
  autoReset?: boolean | undefined
  run: (context: BrowserFlowContext<P>) => Promise<void>
}

export type BrowserFlowResult = {
  id: string
  ok: boolean
  durationMs: number
  error: unknown
  pageErrors: readonly string[]
  consoleErrors: readonly string[]
}

export type BrowserSuiteReport = {
  ok: boolean
  total: number
  passed: number
  failed: number
  durationMs: number
  perFlowMs: number
  results: BrowserFlowResult[]
  failures: BrowserFlowResult[]
}

export type BrowserSuiteOptions<P extends SuitePage = SuitePage> = {
  /** Opens one isolated browser tab already navigated to the app origin (and authenticated if needed). */
  openTab: (lane: number) => Promise<BrowserSuiteTabHandle<P>>
  /** Number of parallel reused browser tabs for `runAll()`. Default `1`. */
  lanes?: number | undefined
  /** Options forwarded to `browserHarness(page, options)`. */
  harness?: BrowserHarnessOptions | undefined
  /** Default options merged into every pre-flow `harness.reset()` (e.g. `{ remount: false }` for faster soft resets). */
  resetDefaults?: TestResetOptions | undefined
  /** Freezes CSS animations and transitions on each pooled tab so `settled()` never waits on fades (default `false`). */
  freezeAnimations?: boolean | undefined
  /** Fails a flow if any uncaught `pageerror` fires during it. Default `true`. */
  failOnPageError?: boolean | undefined
  /** Fails a flow if any `console.error` fires during it. Default `false`. */
  failOnConsoleError?: boolean | undefined
}

export type BrowserSuite<P extends SuitePage = SuitePage> = {
  /** Runs one flow on a pooled reused tab (opening a tab lazily on first use). */
  run: (flow: BrowserFlow<P>) => Promise<BrowserFlowResult>
  /** Runs a list of flows across up to `lanes` parallel reused tabs and returns a structured report. */
  runAll: (flows: readonly BrowserFlow<P>[]) => Promise<BrowserSuiteReport>
  /** Closes every open harness and browser tab. */
  close: () => Promise<void>
}

type LaneSlot<P extends SuitePage> = {
  lane: number
  tab: BrowserSuiteTabHandle<P>
  harness: BrowserHarness
  busy: boolean
}

function errorMessageOf(value: unknown): string {
  if (value instanceof Error) return value.message
  return String(value)
}

function consoleErrorTextOf(message: SuiteConsoleMessage): string | undefined {
  return message.type() === ActionStatus.error ? message.text() : undefined
}

/**
 * Tier 2 (real browser) E2E suite runner over `browserHarness`: manages pooled reused browser tabs, runs atomic
 * `harness.reset()` before each flow, captures uncaught `pageerror` / `console.error` events, and runs flows either
 * one-by-one (`run()`) or in parallel across isolated tabs (`runAll()`).
 */
export function createBrowserSuite<P extends SuitePage = SuitePage>(options: BrowserSuiteOptions<P>): BrowserSuite<P> {
  const maxLanes = Math.max(1, options.lanes ?? 1)
  const failOnPageError = options.failOnPageError !== false
  const failOnConsoleError = options.failOnConsoleError === true
  const freezeAnimations = options.freezeAnimations === true
  const resetDefaults = options.resetDefaults
  const slots: LaneSlot<P>[] = []
  let closed = false

  async function openLane(lane: number): Promise<LaneSlot<P>> {
    const tab = await options.openTab(lane)
    const harness = browserHarness(tab.page, options.harness)
    await harness.ready()
    if (freezeAnimations) await harness.setAnimationsFrozen(true)
    await harness.settled()
    const slot: LaneSlot<P> = { lane, tab, harness, busy: false }
    slots.push(slot)
    return slot
  }

  async function acquireSlot(): Promise<LaneSlot<P>> {
    if (closed) throw new Error("BrowserSuite is already closed.")
    const idle = slots.find((slot) => !slot.busy)
    if (idle) {
      idle.busy = true
      return idle
    }
    const created = await openLane(slots.length)
    created.busy = true
    return created
  }

  async function executeOnSlot(slot: LaneSlot<P>, flow: BrowserFlow<P>): Promise<BrowserFlowResult> {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    const onPageError = (err: Error) => {
      pageErrors.push(errorMessageOf(err))
    }
    const onConsole = (msg: SuiteConsoleMessage) => {
      const text = consoleErrorTextOf(msg)
      if (text !== undefined) consoleErrors.push(text)
    }
    const page = slot.tab.page
    page.on?.("pageerror", onPageError)
    page.on?.("console", onConsole)

    const started = performance.now()
    let caught: unknown
    try {
      if (flow.autoReset !== false) {
        const resetOptions: TestResetOptions = {
          ...resetDefaults,
          ...flow.reset,
          ...(flow.route === undefined ? {} : { route: flow.route }),
        }
        await slot.harness.reset(resetOptions)
      }
      await flow.run({ page, harness: slot.harness, lane: slot.lane })
      if (failOnPageError && pageErrors.length > 0) {
        caught = new Error(`Uncaught pageerror in "${flow.id}": ${pageErrors.join("; ")}`)
      } else if (failOnConsoleError && consoleErrors.length > 0) {
        caught = new Error(`console.error in "${flow.id}": ${consoleErrors.join("; ")}`)
      }
    } catch (error: unknown) {
      caught = error
    } finally {
      page.off?.("pageerror", onPageError)
      page.off?.("console", onConsole)
    }

    return {
      id: flow.id,
      ok: caught === undefined,
      durationMs: performance.now() - started,
      error: caught,
      pageErrors,
      consoleErrors,
    }
  }

  async function run(flow: BrowserFlow<P>): Promise<BrowserFlowResult> {
    const slot = await acquireSlot()
    try {
      return await executeOnSlot(slot, flow)
    } finally {
      slot.busy = false
    }
  }

  async function runAll(flows: readonly BrowserFlow<P>[]): Promise<BrowserSuiteReport> {
    if (closed) throw new Error("BrowserSuite is already closed.")
    const started = performance.now()
    const laneCount = Math.min(maxLanes, Math.max(1, flows.length))
    const missing = Math.max(0, laneCount - slots.length)
    if (missing > 0) {
      const startIndex = slots.length
      await Promise.all(Array.from({ length: missing }, (_, offset) => openLane(startIndex + offset)))
    }
    const results: (BrowserFlowResult | undefined)[] = Array.from({ length: flows.length })
    let cursor = 0
    const drain = async (slot: LaneSlot<P>): Promise<void> => {
      if (cursor >= flows.length) return
      const index = cursor
      cursor += 1
      const flow = flows[index]
      if (flow !== undefined) results[index] = await executeOnSlot(slot, flow)
      await drain(slot)
    }
    await Promise.all(
      slots.slice(0, laneCount).map(async (slot) => {
        slot.busy = true
        try {
          await drain(slot)
        } finally {
          slot.busy = false
        }
      }),
    )
    const finished = results.filter((entry): entry is BrowserFlowResult => entry !== undefined)
    const failures = finished.filter((entry) => !entry.ok)
    const durationMs = performance.now() - started
    return {
      ok: failures.length === 0,
      total: finished.length,
      passed: finished.length - failures.length,
      failed: failures.length,
      durationMs,
      perFlowMs: finished.length > 0 ? durationMs / finished.length : 0,
      results: finished,
      failures,
    }
  }

  async function close(): Promise<void> {
    if (closed) return
    closed = true
    const toClose = slots.splice(0, slots.length)
    await Promise.all(
      toClose.map(async (slot) => {
        await slot.harness.close().catch(() => undefined)
        await slot.tab.close().catch(() => undefined)
      }),
    )
  }

  return { run, runAll, close }
}
