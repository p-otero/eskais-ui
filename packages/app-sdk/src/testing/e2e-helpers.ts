import type { TestResetOptions } from "../controller/harness-types.ts"
import { isRecord } from "../core/guards.ts"
import type { BrowserHarnessOptions, FastCaptureOptions } from "./browser-harness.ts"
import {
  createBrowserSuite,
  type BrowserFlow,
  type BrowserSuite,
  type BrowserSuiteReport,
  type BrowserSuiteTabHandle,
  type SuitePage,
} from "./e2e-suite.ts"
import { PngDiffKind, type PngDiffOptions } from "./png-diff.ts"
import {
  runVisualMatrix,
  type VisualBaselineStore,
  type VisualMatrixOptions,
  type VisualMatrixReport,
  type VisualScreen,
  type VisualVariant,
} from "./visual-matrix.ts"

/** Cookie descriptor accepted by Playwright `BrowserContext.addCookies(...)`. */
export type PlaywrightCookie = {
  name: string
  value: string
  url?: string
  domain?: string
  path?: string
}

/** Structural subset of Playwright's `BrowserContext`, typed without importing `playwright`. */
export type PlaywrightContextLike<P extends SuitePage = SuitePage> = {
  addCookies?: ((cookies: readonly PlaywrightCookie[]) => Promise<unknown>) | undefined
  addInitScript?: ((script: () => void) => Promise<unknown>) | undefined
  newPage: () => Promise<
    P & { goto: (url: string) => Promise<unknown>; setDefaultTimeout?: ((ms: number) => void) | undefined }
  >
  close: () => Promise<void>
}

/** Structural subset of Playwright's `Browser`, typed without importing `playwright`. */
export type PlaywrightBrowserLike<P extends SuitePage = SuitePage> = {
  newContext: (options?: Record<string, unknown>) => Promise<PlaywrightContextLike<P>>
}

/** Per-profile overrides merged on top of the base `playwrightTabOpener` options when a flow specifies `profile`. */
export type PlaywrightTabProfileOptions<P extends SuitePage = SuitePage> = {
  route?: string | undefined
  cookies?: readonly PlaywrightCookie[] | undefined
  locale?: string | undefined
  viewport?: { width: number; height: number } | undefined
  deviceScaleFactor?: number | undefined
  contextOptions?: Record<string, unknown> | undefined
  timeoutMs?: number | undefined
  disableEventSource?: boolean | undefined
  initScripts?: readonly (() => void)[] | undefined
  setup?: ((page: P, lane: number, profile?: string) => Promise<void>) | undefined
}

export type PlaywrightTabOpenerOptions<P extends SuitePage = SuitePage> = {
  /** Base URL of the running app (e.g. `"http://localhost:3000"`). */
  origin: string
  /** Initial route opened once when a tab boots (default `"/"`). */
  route?: string | undefined
  /** Cookies added to every fresh isolated context (e.g. session cookie). */
  cookies?: readonly PlaywrightCookie[] | undefined
  /** Browser locale (e.g. `"es-ES"`). */
  locale?: string | undefined
  /** Viewport size (default `{ width: 1440, height: 900 }`). */
  viewport?: { width: number; height: number } | undefined
  /** Device pixel ratio (e.g. `2` for crisp @2x visual captures). */
  deviceScaleFactor?: number | undefined
  /** Extra options forwarded to `browser.newContext(...)`. */
  contextOptions?: Record<string, unknown> | undefined
  /** Default Playwright action timeout in ms on each opened page. */
  timeoutMs?: number | undefined
  /** Replaces `window.EventSource` with a no-op stub so SSE streams never hold connections open. */
  disableEventSource?: boolean | undefined
  /** Scripts injected via `context.addInitScript(...)` before the first navigation on every opened tab. */
  initScripts?: readonly (() => void)[] | undefined
  /** Named device/viewport profiles (e.g. `mobile`) selected by `flow.profile` in `createBrowserSuite` / `createE2E`. */
  profiles?: Record<string, PlaywrightTabProfileOptions<P>> | undefined
  /** Optional hook run once per opened tab before returning it to the pool. */
  setup?: ((page: P, lane: number, profile?: string) => Promise<void>) | undefined
}

/**
 * Builds an `openTab` callback compatible with both `createBrowserSuite` and `runVisualMatrix` from any Playwright
 * `Browser`, removing repeated `newContext` / cookie / viewport / `goto` setup boilerplate.
 */
export function playwrightTabOpener<P extends SuitePage = SuitePage>(
  browser: PlaywrightBrowserLike<P>,
  options: PlaywrightTabOpenerOptions<P>,
): (lane: number, profile?: string) => Promise<BrowserSuiteTabHandle<P>> {
  const originBase = options.origin.replace(/\/+$/u, "")

  return async (lane: number, profile?: string): Promise<BrowserSuiteTabHandle<P>> => {
    const override = profile === undefined ? undefined : options.profiles?.[profile]
    if (profile !== undefined && override === undefined) {
      const known = Object.keys(options.profiles ?? {})
      throw new Error(
        `Unknown browser profile "${profile}".${known.length > 0 ? ` Available profiles: ${known.join(", ")}.` : ""}`,
      )
    }

    const route = override?.route ?? options.route ?? "/"
    const baseUrl = `${originBase}${route.startsWith("/") ? route : `/${route}`}`
    const locale = override?.locale ?? options.locale
    const deviceScaleFactor = override?.deviceScaleFactor ?? options.deviceScaleFactor
    const contextOptions: Record<string, unknown> = {
      viewport: override?.viewport ?? options.viewport ?? { width: 1440, height: 900 },
      ...(locale === undefined ? {} : { locale }),
      ...(deviceScaleFactor === undefined ? {} : { deviceScaleFactor }),
      ...options.contextOptions,
      ...override?.contextOptions,
    }
    const cookies = [...(options.cookies ?? []), ...(override?.cookies ?? [])]
    const disableEventSource = override?.disableEventSource ?? options.disableEventSource
    const initScripts = [...(options.initScripts ?? []), ...(override?.initScripts ?? [])]
    const timeoutMs = override?.timeoutMs ?? options.timeoutMs
    const setup = override?.setup ?? options.setup

    const context = await browser.newContext(contextOptions)
    try {
      if (cookies.length > 0 && context.addCookies) {
        await context.addCookies(cookies)
      }
      if (disableEventSource === true && context.addInitScript) {
        await context.addInitScript(() => {
          Object.defineProperty(globalThis, "EventSource", {
            configurable: true,
            writable: true,
            value: class {
              addEventListener() {
                return undefined
              }
              close() {
                return undefined
              }
            },
          })
        })
      }
      if (context.addInitScript && initScripts.length > 0) {
        const registerInit = context.addInitScript.bind(context)
        await initScripts.reduce<Promise<unknown>>(
          (chain, script) => chain.then(() => registerInit(script)),
          Promise.resolve(),
        )
      }
      const page = await context.newPage()
      if (timeoutMs !== undefined && page.setDefaultTimeout) page.setDefaultTimeout(timeoutMs)
      await page.goto(baseUrl)
      if (setup) await setup(page, lane, profile)
      return { page, close: () => context.close() }
    } catch (error) {
      await context.close().catch(() => undefined)
      throw error
    }
  }
}

function safeBaselineFilename(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]+/gu, "_")
  if (cleaned === "" || cleaned === "." || cleaned === "..") {
    throw new Error(`Invalid baseline snapshot name: "${name}".`)
  }
  return cleaned.endsWith(".png") ? cleaned : `${cleaned}.png`
}

/**
 * Node filesystem `VisualBaselineStore` backed by `<directory>/<name>.png`. Uses dynamic `node:fs/promises` and
 * `node:path` imports so browser bundles never pull Node built-ins unless called.
 */
export function fsBaselines(directory: string): VisualBaselineStore {
  return {
    async read(name: string): Promise<Uint8Array | undefined> {
      const [{ readFile }, { join }] = await Promise.all([import("node:fs/promises"), import("node:path")])
      try {
        const buffer = await readFile(join(directory, safeBaselineFilename(name)))
        return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      } catch (error: unknown) {
        if (isRecord(error) && error.code === "ENOENT") {
          return undefined
        }
        throw error
      }
    },
    async write(name: string, bytes: Uint8Array): Promise<void> {
      const [{ mkdir, writeFile }, { join }] = await Promise.all([import("node:fs/promises"), import("node:path")])
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, safeBaselineFilename(name)), bytes)
    },
  }
}

function isVisualReport(report: BrowserSuiteReport | VisualMatrixReport): report is VisualMatrixReport {
  return "updated" in report
}

/** Formats a concise human-readable summary of a `BrowserSuiteReport` or `VisualMatrixReport`. */
export function formatReport(report: BrowserSuiteReport | VisualMatrixReport): string {
  if (isVisualReport(report)) {
    const header = `Visual matrix: ${String(report.passed)}/${String(report.total)} passed, ${String(report.failed)} failed (${report.durationMs.toFixed(0)} ms, ${report.perStateMs.toFixed(1)} ms/state)`
    if (report.failures.length === 0) return header
    const lines = report.failures.map((entry) => {
      const diff = entry.diff
      if (diff === undefined) return `  - ${entry.name}: missing diff`
      if (diff.kind === PngDiffKind.sizeMismatch) {
        return `  - ${entry.name}: size mismatch (${String(diff.width)}x${String(diff.height)})`
      }
      if (diff.kind === PngDiffKind.missingBaseline) {
        return `  - ${entry.name}: missing baseline`
      }
      return `  - ${entry.name}: ${(diff.diffRatio * 100).toFixed(3)}% pixels differ (${String(diff.diffPixels)}/${String(diff.totalPixels)})`
    })
    return `${header}\n${lines.join("\n")}`
  }
  const header = `Browser suite: ${String(report.passed)}/${String(report.total)} passed, ${String(report.failed)} failed (${report.durationMs.toFixed(0)} ms, ${report.perFlowMs.toFixed(1)} ms/flow)`
  if (report.failures.length === 0) return header
  const lines = report.failures.map((entry) => {
    const msg = entry.error instanceof Error ? entry.error.message : String(entry.error)
    return `  - ${entry.id}: ${msg}`
  })
  return `${header}\n${lines.join("\n")}`
}

/** Throws a formatted `Error` listing every failed flow or visual diff when `report.ok` is `false`. */
export function assertReportOk(report: BrowserSuiteReport | VisualMatrixReport): void {
  if (!report.ok) throw new Error(formatReport(report))
}

export type E2EVisualInput = {
  screens: readonly VisualScreen[]
  variants: readonly VisualVariant[]
  lanes?: number | undefined
  baselines?: VisualBaselineStore | undefined
  updateBaselines?: boolean | undefined
  diff?: PngDiffOptions | undefined
  capture?: FastCaptureOptions | undefined
  freezeAnimations?: boolean | undefined
}

export type CreateE2EOptions<P extends SuitePage = SuitePage> = {
  /** Shared tab opener used by both browser flows (Tier 2) and visual matrices (Tier 3). */
  openTab: (lane: number, profile?: string) => Promise<BrowserSuiteTabHandle<P>>
  /** Default parallel reused tabs for Tier 2 browser flows. Default `1`. */
  lanes?: number | undefined
  /** Default parallel isolated tabs for Tier 3 visual matrices. Default `4`. */
  visualLanes?: number | undefined
  /** Default baseline store for Tier 3 visual matrices (e.g. `fsBaselines("e2e/__snapshots__")`). */
  baselines?: VisualBaselineStore | undefined
  /** Default `updateBaselines` flag for Tier 3 visual matrices. */
  updateBaselines?: boolean | undefined
  /** Require `<AppTestHarness>` on each Tier 2 tab (default `true`). Set `false` for static sites without a harness. */
  requireHarness?: boolean | undefined
  /** Default options merged into every Tier 2 pre-flow `harness.reset()` (e.g. `{ remount: false }`). */
  resetDefaults?: TestResetOptions | undefined
  /** Freezes CSS animations/transitions during Tier 2 flows so `settled()` skips fade delays (default `true`). */
  freezeFlowAnimations?: boolean | undefined
  harness?: BrowserHarnessOptions | undefined
  failOnPageError?: boolean | undefined
  failOnConsoleError?: boolean | undefined
}

export type E2ERunner<P extends SuitePage = SuitePage> = {
  /** Runs one browser flow on a pooled reused tab and returns its result. */
  runFlow: (flow: BrowserFlow<P>) => ReturnType<BrowserSuite<P>["run"]>
  /** Runs all browser flows across pooled reused tabs and returns the report. */
  runFlows: (flows: readonly BrowserFlow<P>[]) => Promise<BrowserSuiteReport>
  /** Runs all browser flows and throws a formatted error if any fails. */
  assertFlows: (flows: readonly BrowserFlow<P>[]) => Promise<BrowserSuiteReport>
  /** Runs a `screens × variants` visual matrix and returns the report. */
  runVisual: (input: E2EVisualInput) => Promise<VisualMatrixReport>
  /** Runs a visual matrix and throws a formatted error if any snapshot differs. */
  assertVisual: (input: E2EVisualInput) => Promise<VisualMatrixReport>
  /** Closes all pooled Tier 2 tabs cleanly. */
  close: () => Promise<void>
}

/**
 * Unified declarative runner combining Tier 2 (`createBrowserSuite`) and Tier 3 (`runVisualMatrix`) over a single
 * `openTab` setup, with built-in formatted assertions (`assertFlows`, `assertVisual`).
 */
export function createE2E<P extends SuitePage = SuitePage>(options: CreateE2EOptions<P>): E2ERunner<P> {
  const suite = createBrowserSuite({
    openTab: options.openTab,
    lanes: options.lanes,
    harness: options.harness,
    requireHarness: options.requireHarness,
    resetDefaults: options.resetDefaults,
    freezeAnimations: options.freezeFlowAnimations !== false,
    failOnPageError: options.failOnPageError,
    failOnConsoleError: options.failOnConsoleError,
  })

  const runFlows = (flows: readonly BrowserFlow<P>[]): Promise<BrowserSuiteReport> => suite.runAll(flows)

  const assertFlows = async (flows: readonly BrowserFlow<P>[]): Promise<BrowserSuiteReport> => {
    const report = await runFlows(flows)
    assertReportOk(report)
    return report
  }

  const runVisual = (input: E2EVisualInput): Promise<VisualMatrixReport> => {
    const matrixOptions: VisualMatrixOptions = {
      screens: input.screens,
      variants: input.variants,
      openTab: options.openTab,
      lanes: input.lanes ?? options.visualLanes,
      baselines: input.baselines ?? options.baselines,
      updateBaselines: input.updateBaselines ?? options.updateBaselines,
      diff: input.diff,
      capture: input.capture,
      freezeAnimations: input.freezeAnimations,
      harness: options.harness,
    }
    return runVisualMatrix(matrixOptions)
  }

  const assertVisual = async (input: E2EVisualInput): Promise<VisualMatrixReport> => {
    const report = await runVisual(input)
    assertReportOk(report)
    return report
  }

  return {
    runFlow: suite.run,
    runFlows,
    assertFlows,
    runVisual,
    assertVisual,
    close: suite.close,
  }
}
