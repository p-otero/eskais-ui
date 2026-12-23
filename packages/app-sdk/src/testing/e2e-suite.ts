import { createControllerScope, type Controller, type ControllerScope } from "../controller/controller.ts"
import { pendingIn, settleScope, type PendingWork, type SettledOptions } from "../controller/settle.ts"
import {
  assertNoTestLeaks,
  observersIn,
  registerInScope,
  resetTestClients,
  type TestQueryClientLike,
} from "../controller/test-clients.ts"
import type { TestResetOptions } from "../controller/harness-types.ts"
import { ActionStatus } from "../core/constants.ts"
import { browserHarness, type BrowserHarness, type BrowserHarnessOptions, type HarnessPage } from "./browser-harness.ts"

export type { TestQueryClientLike }

const defaultSettleMs = 10_000

export type ControllerTestHostOptions<Client extends TestQueryClientLike | undefined = undefined> = {
  /** Optional `QueryClient` cleared on `reset()` and checked for leaked observers on `assertNoLeaks()`. */
  client?: Client
  /** Extra cleanup run during `reset()`, after the cache is cleared (e.g. reseeding an in-memory service). */
  onReset?: (() => void | Promise<void>) | undefined
}

export type ControllerTestHost<Client extends TestQueryClientLike | undefined = undefined> = {
  readonly client: Client
  readonly scope: ControllerScope
  /** Registers a controller in `scope` and returns it; its own `dispose()` takes it out again. */
  use: <C extends Controller<unknown, Record<string, unknown>>>(controller: C) => C
  /** Waits until every controller in `scope` is settled; `timeoutMs` (default 10 s) names what is still pending. */
  settled: (options?: SettledOptions) => Promise<void>
  /** What the controllers still wait for. */
  pending: () => readonly PendingWork[]
  /**
   * Cancels reads, clears `client` if present, runs `onReset`, resets every controller, reads again what was on show
   * and waits to settle.
   */
  reset: () => Promise<void>
  /** Disposes every controller in `scope` and clears `client` if present. */
  dispose: () => void
  /** Throws when any controller remains registered or any observer still holds a read (counted before `dispose`). */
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
  const clients = client === undefined ? [] : [client]
  const { onReset } = options
  let leakedAtDispose = 0

  const use = <C extends Controller<unknown, Record<string, unknown>>>(controller: C): C =>
    registerInScope(scope, controller)

  const settled = (settleOptions: SettledOptions = {}): Promise<void> =>
    settleScope(scope, { timeoutMs: settleOptions.timeoutMs ?? defaultSettleMs })

  const reset = async (): Promise<void> => {
    await resetTestClients(clients, scope, onReset)
    await settled()
  }

  const dispose = (): void => {
    scope.dispose()
    leakedAtDispose = observersIn(clients)
    for (const each of clients) each.clear?.()
  }

  const assertNoLeaks = (): void => {
    assertNoTestLeaks("ControllerTestHost", scope, Math.max(leakedAtDispose, observersIn(clients)))
  }

  return { client, scope, use, settled, pending: () => pendingIn(scope), reset, dispose, assertNoLeaks }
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
  /** Named tab profile active for this flow, if any (e.g. `"mobile"`). */
  profile?: string | undefined
}

export type BrowserFlow<P extends SuitePage = SuitePage> = {
  /** Stable identifier reported in results and failures. */
  id: string
  /** Optional named context/viewport profile passed to `openTab(lane, profile)` so desktop and mobile flows share one suite. */
  profile?: string | undefined
  /** Optional route passed to atomic `harness.reset({ route })` before running the flow. */
  route?: string | undefined
  /** Extra reset options merged with `route` (e.g. `storage: false` or `appearance`). */
  reset?: TestResetOptions | undefined
  /** Set `false` to skip the automatic pre-flow `harness.reset()`. Default `true` when `requireHarness` is `true`, `false` otherwise. */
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
  /** Opens one isolated browser tab already navigated to the app origin (and authenticated if needed). Receives the flow's optional `profile`. */
  openTab: (lane: number, profile?: string) => Promise<BrowserSuiteTabHandle<P>>
  /** Number of parallel reused browser tabs for `runAll()`. Default `1`. */
  lanes?: number | undefined
  /** Options forwarded to `browserHarness(page, options)`. */
  harness?: BrowserHarnessOptions | undefined
  /** Require `<AppTestHarness>` on each tab (default `true`). Set `false` for static sites or pages without `AppTestHarness`. */
  requireHarness?: boolean | undefined
  /** Default options merged into every pre-flow `harness.reset()` (e.g. `{ remount: false }` for faster soft resets). */
  resetDefaults?: TestResetOptions | undefined
  /** Freezes CSS animations and transitions on each pooled tab so `settled()` never waits on fades (default `true`). */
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
  profile: string | undefined
  tab: BrowserSuiteTabHandle<P>
  harness: BrowserHarness
  busy: boolean
}

type SlotWaiter<P extends SuitePage> = { resolve: (slot: LaneSlot<P>) => void; reject: (error: Error) => void }

const DEFAULT_PROFILE_KEY = ""

function profileKeyOf(profile: string | undefined): string {
  return profile === undefined ? DEFAULT_PROFILE_KEY : `profile:${profile}`
}

function allocateProfileLanes(
  groups: readonly { key: string; profile: string | undefined; indices: number[] }[],
  maxLanes: number,
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const group of groups) counts.set(group.key, 1)
  let remaining = maxLanes - groups.length
  while (remaining > 0) {
    let bestKey: string | undefined
    let bestRatio = 0
    for (const group of groups) {
      const assigned = counts.get(group.key) ?? 1
      if (assigned >= group.indices.length) continue
      const ratio = group.indices.length / assigned
      if (ratio > bestRatio) {
        bestRatio = ratio
        bestKey = group.key
      }
    }
    if (bestKey === undefined) break
    counts.set(bestKey, (counts.get(bestKey) ?? 1) + 1)
    remaining -= 1
  }
  return counts
}

function errorMessageOf(value: unknown): string {
  if (value instanceof Error) return value.message
  return String(value)
}

function consoleErrorTextOf(message: SuiteConsoleMessage): string | undefined {
  return message.type() === ActionStatus.error ? message.text() : undefined
}

function listOf<V>(lists: Map<string, V[]>, profile: string | undefined): V[] {
  const key = profileKeyOf(profile)
  const list = lists.get(key) ?? []
  lists.set(key, list)
  return list
}

/**
 * Tier 2 (real browser) E2E suite runner over `browserHarness`: manages pooled reused browser tabs, runs atomic
 * `harness.reset()` before each flow, captures uncaught `pageerror` / `console.error` events, and runs flows either
 * one-by-one (`run()`) or in parallel across isolated tabs (`runAll()`).
 */
export function createBrowserSuite<P extends SuitePage = SuitePage>(options: BrowserSuiteOptions<P>): BrowserSuite<P> {
  const maxLanes = Math.max(1, options.lanes ?? 1)
  const requireHarness = options.requireHarness !== false
  const failOnPageError = options.failOnPageError !== false
  const failOnConsoleError = options.failOnConsoleError === true
  const freezeAnimations = options.freezeAnimations !== false
  const resetDefaults = options.resetDefaults
  const slotsByProfile = new Map<string, LaneSlot<P>[]>()
  const openingByProfile = new Map<string, number>()
  const waitersByProfile = new Map<string, SlotWaiter<P>[]>()
  let closed = false

  const poolFor = (profile: string | undefined) => listOf(slotsByProfile, profile)
  const waitersFor = (profile: string | undefined) => listOf(waitersByProfile, profile)

  async function closeSlot(tab: BrowserSuiteTabHandle<P>, harness: BrowserHarness): Promise<void> {
    await harness.close().catch(() => undefined)
    await tab.close().catch(() => undefined)
  }

  async function openBusyLane(lane: number, profile: string | undefined): Promise<LaneSlot<P>> {
    const tab = await options.openTab(lane, profile)
    const harness = browserHarness(tab.page, options.harness)
    try {
      if (requireHarness) await harness.ready()
      if (freezeAnimations) await harness.setAnimationsFrozen(true)
      if (requireHarness) await harness.settled()
    } catch (error: unknown) {
      await closeSlot(tab, harness)
      throw error
    }
    if (closed) {
      await closeSlot(tab, harness)
      throw new Error("BrowserSuite is already closed.")
    }
    const slot: LaneSlot<P> = { lane, profile, tab, harness, busy: true }
    poolFor(profile).push(slot)
    return slot
  }

  /**
   * Spec: one exclusive queue per profile. A flow takes an idle tab, opens one while the profile has fewer than `limit`
   * tabs (open or opening), or waits for the next released tab, so two flows never share a tab.
   */
  async function acquireSlot(profile: string | undefined, limit: number): Promise<LaneSlot<P>> {
    if (closed) throw new Error("BrowserSuite is already closed.")
    const pool = poolFor(profile)
    const idle = pool.find((slot) => !slot.busy)
    if (idle) {
      idle.busy = true
      return idle
    }
    const key = profileKeyOf(profile)
    const opening = openingByProfile.get(key) ?? 0
    if (pool.length + opening < limit) {
      openingByProfile.set(key, opening + 1)
      try {
        return await openBusyLane(pool.length + opening, profile)
      } finally {
        openingByProfile.set(key, (openingByProfile.get(key) ?? 1) - 1)
      }
    }
    return new Promise((resolve, reject) => {
      waitersFor(profile).push({ resolve, reject })
    })
  }

  function releaseSlot(slot: LaneSlot<P>): void {
    const next = waitersFor(slot.profile).shift()
    if (next === undefined) {
      slot.busy = false
      return
    }
    next.resolve(slot)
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
      const shouldReset = requireHarness ? flow.autoReset !== false : flow.autoReset === true
      if (shouldReset) {
        const resetOptions: TestResetOptions = {
          ...resetDefaults,
          ...flow.reset,
          ...(flow.route === undefined ? {} : { route: flow.route }),
        }
        await slot.harness.reset(resetOptions)
      }
      await flow.run({ page, harness: slot.harness, lane: slot.lane, profile: slot.profile })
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
    const slot = await acquireSlot(flow.profile, maxLanes)
    try {
      return await executeOnSlot(slot, flow)
    } finally {
      releaseSlot(slot)
    }
  }

  async function runProfileGroup(
    profile: string | undefined,
    indices: readonly number[],
    laneCount: number,
    flows: readonly BrowserFlow<P>[],
    results: (BrowserFlowResult | undefined)[],
  ): Promise<void> {
    const effectiveLanes = Math.min(laneCount, Math.max(1, indices.length))
    let cursor = 0
    const drain = async (slot: LaneSlot<P>): Promise<void> => {
      if (cursor >= indices.length) return
      const index = indices[cursor]
      cursor += 1
      if (index !== undefined) {
        const flow = flows[index]
        if (flow !== undefined) results[index] = await executeOnSlot(slot, flow)
      }
      await drain(slot)
    }
    await Promise.all(
      Array.from({ length: effectiveLanes }, async () => {
        const slot = await acquireSlot(profile, laneCount)
        try {
          await drain(slot)
        } finally {
          releaseSlot(slot)
        }
      }),
    )
  }

  async function runAll(flows: readonly BrowserFlow<P>[]): Promise<BrowserSuiteReport> {
    if (closed) throw new Error("BrowserSuite is already closed.")
    const started = performance.now()
    const results: (BrowserFlowResult | undefined)[] = Array.from({ length: flows.length })
    const groupMap = new Map<string, { key: string; profile: string | undefined; indices: number[] }>()
    for (let index = 0; index < flows.length; index += 1) {
      const flow = flows[index]
      if (flow === undefined) continue
      const key = profileKeyOf(flow.profile)
      let group = groupMap.get(key)
      if (group === undefined) {
        group = { key, profile: flow.profile, indices: [] }
        groupMap.set(key, group)
      }
      group.indices.push(index)
    }
    const groups = [...groupMap.values()]
    if (groups.length === 1) {
      const only = groups[0]
      if (only !== undefined) {
        await runProfileGroup(only.profile, only.indices, maxLanes, flows, results)
      }
    } else if (groups.length <= maxLanes) {
      const allocation = allocateProfileLanes(groups, maxLanes)
      await Promise.all(
        groups.map((group) =>
          runProfileGroup(group.profile, group.indices, allocation.get(group.key) ?? 1, flows, results),
        ),
      )
    } else {
      let groupCursor = 0
      const runNextGroup = async (): Promise<void> => {
        if (groupCursor >= groups.length) return
        const group = groups[groupCursor]
        groupCursor += 1
        if (group !== undefined) {
          await runProfileGroup(group.profile, group.indices, 1, flows, results)
        }
        await runNextGroup()
      }
      await Promise.all(Array.from({ length: maxLanes }, () => runNextGroup()))
    }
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
    const toClose: LaneSlot<P>[] = []
    for (const pool of slotsByProfile.values()) {
      toClose.push(...pool.splice(0, pool.length))
    }
    slotsByProfile.clear()
    const waiting = [...waitersByProfile.values()].flatMap((waiters) => waiters.splice(0, waiters.length))
    for (const waiter of waiting) waiter.reject(new Error("BrowserSuite is already closed."))
    await Promise.all(toClose.map((slot) => closeSlot(slot.tab, slot.harness)))
  }

  return { run, runAll, close }
}
