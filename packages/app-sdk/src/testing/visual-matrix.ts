import {
  browserHarness,
  type BrowserAppearance,
  type BrowserHarness,
  type BrowserHarnessOptions,
  type FastCaptureOptions,
  type HarnessPage,
} from "./browser-harness.ts"
import { comparePng, PngDiffKind, type PngDiffOptions, type PngDiffResult } from "./png-diff.ts"

/**
 * What a visual run does with each capture: `compare` it with its baseline (a missing baseline fails), `update` the
 * baseline with it, or only `capture` it (for `onCapture`, with no baseline involved).
 */
export const VisualMode = { compare: "compare", update: "update", capture: "capture" } as const
export type VisualMode = (typeof VisualMode)[keyof typeof VisualMode]

/** What happened to one capture, by mode. */
export const VisualOutcome = { compared: "compared", updated: "updated", captured: "captured" } as const
export type VisualOutcome = (typeof VisualOutcome)[keyof typeof VisualOutcome]

export type VisualScreen = {
  /** Stable identifier used in snapshot names (e.g. `"customers"`). */
  id: string
  /** Route path (and optional query) navigated via `harness.reset({ route })`. */
  route: string
  /** Optional setup run after navigation and settle (e.g. opening a dialog or menu via UI SDK). */
  prepare?: ((page: HarnessPage, harness: BrowserHarness) => Promise<void>) | undefined
}

export type VisualVariant = {
  /** Stable identifier appended to the snapshot name (e.g. `"dark-compact-sm"`). */
  id: string
  appearance: BrowserAppearance
}

export type AppearanceAxes = {
  dark?: readonly boolean[] | undefined
  themes?: readonly (string | null)[] | undefined
  densities?: readonly (string | null)[] | undefined
  radii?: readonly (string | null)[] | undefined
  elevations?: readonly (string | null)[] | undefined
}

export type VisualBaselineStore = {
  read: (name: string) => Promise<Uint8Array | undefined>
  write: (name: string, bytes: Uint8Array) => Promise<void>
}

export type VisualTabHandle = {
  page: HarnessPage
  close: () => Promise<void>
}

export type VisualCaptureResult = {
  name: string
  screen: string
  variant: string
  bytes: number
  durationMs: number
  /** Compared with its baseline, written as the baseline, or only captured. */
  outcome: VisualOutcome
  /** The comparison (`missing-baseline` when there was none), or the `updated` marker; none when only captured. */
  diff: PngDiffResult | undefined
}

export type VisualMatrixOptions = {
  screens: readonly VisualScreen[]
  variants: readonly VisualVariant[]
  /**
   * Opens one isolated browser tab (own `BrowserContext` so Chrome keeps delivering frames to every tab in parallel),
   * already signed in and navigated to the app origin.
   */
  openTab: (lane: number) => Promise<VisualTabHandle>
  /** Number of parallel browser tabs (default `Math.min(4, screens.length)`). */
  lanes?: number | undefined
  /** Baseline store for comparing or updating reference PNGs; `compare` and `update` need one. */
  baselines?: VisualBaselineStore | undefined
  /** Default `compare`: every capture must match a baseline, and a missing one fails. */
  mode?: VisualMode | undefined
  /** Pixel diff tolerances (`maxChannelDelta` default `2`, `maxDiffRatio` default `0.001`). */
  diff?: PngDiffOptions | undefined
  /** Capture options forwarded to `browserHarness.capture()`. */
  capture?: FastCaptureOptions | undefined
  /** Freezes CSS transitions and animations during captures for pixel determinism (default `true`). */
  freezeAnimations?: boolean | undefined
  /** Options forwarded to `browserHarness(page, options)`. */
  harness?: BrowserHarnessOptions | undefined
  /** Optional hook receiving each captured result and raw image bytes. */
  onCapture?: ((entry: VisualCaptureResult, bytes: Uint8Array) => void | Promise<void>) | undefined
}

export type VisualMatrixReport = {
  ok: boolean
  total: number
  passed: number
  failed: number
  /** Captures compared with a baseline. */
  compared: number
  /** Baselines written. */
  updated: number
  /** Captures taken without a baseline (`mode: "capture"`). */
  captured: number
  durationMs: number
  perStateMs: number
  results: VisualCaptureResult[]
  failures: VisualCaptureResult[]
}

const neutralAppearance: BrowserAppearance = {
  dark: false,
  theme: null,
  density: null,
  radius: null,
  elevation: null,
}

/**
 * Builds the Cartesian product of appearance axes into named `VisualVariant` entries for `visualMatrix`.
 */
export function appearanceVariants(axes: AppearanceAxes): VisualVariant[] {
  const darks = axes.dark ?? [undefined]
  const themes = axes.themes ?? [undefined]
  const densities = axes.densities ?? [undefined]
  const radii = axes.radii ?? [undefined]
  const elevations = axes.elevations ?? [undefined]
  const variants: VisualVariant[] = []

  for (const dark of darks) {
    for (const theme of themes) {
      for (const density of densities) {
        for (const radius of radii) {
          for (const elevation of elevations) {
            const parts: string[] = []
            if (dark !== undefined) parts.push(dark ? "dark" : "light")
            if (theme !== undefined) parts.push(theme ?? "default-theme")
            if (density !== undefined) parts.push(density ?? "default-density")
            if (radius !== undefined) parts.push(radius ?? "default-radius")
            if (elevation !== undefined) parts.push(elevation ?? "default-elevation")
            const appearance: BrowserAppearance = {
              ...(dark === undefined ? {} : { dark }),
              ...(theme === undefined ? {} : { theme }),
              ...(density === undefined ? {} : { density }),
              ...(radius === undefined ? {} : { radius }),
              ...(elevation === undefined ? {} : { elevation }),
            }
            variants.push({ id: parts.length > 0 ? parts.join("-") : "default", appearance })
          }
        }
      }
    }
  }
  return variants
}

const missingBaseline: PngDiffResult = {
  match: false,
  kind: PngDiffKind.missingBaseline,
  diffPixels: 0,
  totalPixels: 0,
  diffRatio: 1,
  width: 0,
  height: 0,
}

async function evaluateBaseline(
  name: string,
  actual: Uint8Array,
  baselines: VisualBaselineStore | undefined,
  mode: VisualMode,
  diffOptions: PngDiffOptions | undefined,
): Promise<{ outcome: VisualOutcome; diff: PngDiffResult | undefined }> {
  if (mode === VisualMode.capture) return { outcome: VisualOutcome.captured, diff: undefined }
  if (baselines === undefined) return { outcome: VisualOutcome.compared, diff: missingBaseline }
  if (mode === VisualMode.update) {
    await baselines.write(name, actual)
    return {
      outcome: VisualOutcome.updated,
      diff: {
        match: true,
        kind: PngDiffKind.updated,
        diffPixels: 0,
        totalPixels: 0,
        diffRatio: 0,
        width: 0,
        height: 0,
      },
    }
  }
  const expected = await baselines.read(name)
  const diff = expected === undefined ? missingBaseline : await comparePng(actual, expected, diffOptions)
  return { outcome: VisualOutcome.compared, diff }
}

/**
 * Runs a visual matrix (`screens × variants`) across `lanes` parallel isolated browser tabs using `browserHarness`.
 * Each tab navigates once per screen and sweeps every appearance variant in place with fast CDP captures.
 */
export async function runVisualMatrix(options: VisualMatrixOptions): Promise<VisualMatrixReport> {
  const startedAt = performance.now()
  const { screens, variants } = options
  const mode = options.mode ?? VisualMode.compare
  if (mode === VisualMode.update && options.baselines === undefined)
    throw new TypeError('visualMatrix: mode "update" needs a `baselines` store to write to.')
  if (screens.length === 0 || variants.length === 0) {
    return {
      ok: true,
      total: 0,
      passed: 0,
      failed: 0,
      compared: 0,
      updated: 0,
      captured: 0,
      durationMs: 0,
      perStateMs: 0,
      results: [],
      failures: [],
    }
  }

  const laneCount = Math.max(1, Math.min(options.lanes ?? 4, screens.length))
  const resultsByIndex: (VisualCaptureResult | undefined)[] = Array.from({ length: screens.length * variants.length })
  let nextScreen = 0

  async function runLane(lane: number): Promise<void> {
    const tab = await options.openTab(lane)
    const harness = browserHarness(tab.page, options.harness)
    try {
      await harness.ready()
      if (options.freezeAnimations !== false) {
        await harness.setAnimationsFrozen(true)
      }
      const processNext = async (): Promise<void> => {
        const screenIndex = nextScreen
        if (screenIndex >= screens.length) return
        nextScreen += 1
        const screen = screens[screenIndex]!
        await harness.setAppearance(neutralAppearance)
        await harness.reset({
          route: screen.route,
          remount: screen.prepare !== undefined,
          storage: false,
          cache: false,
        })
        if (screen.prepare !== undefined) {
          await screen.prepare(tab.page, harness)
          await harness.settled()
        }
        await variants.reduce(async (previous, variant, variantIndex) => {
          await previous
          const stateStart = performance.now()
          await harness.setAppearance(variant.appearance)
          const bytes = await harness.capture(options.capture)
          const name = `${screen.id}--${variant.id}`
          const { outcome, diff } = await evaluateBaseline(name, bytes, options.baselines, mode, options.diff)
          const entry: VisualCaptureResult = {
            name,
            screen: screen.id,
            variant: variant.id,
            bytes: bytes.byteLength,
            durationMs: performance.now() - stateStart,
            outcome,
            diff,
          }
          resultsByIndex[screenIndex * variants.length + variantIndex] = entry
          if (options.onCapture !== undefined) {
            await options.onCapture(entry, bytes)
          }
        }, Promise.resolve())
        await processNext()
      }
      await processNext()
    } finally {
      if (options.freezeAnimations !== false) {
        await harness.setAnimationsFrozen(false).catch(() => undefined)
      }
      await harness.close()
      await tab.close()
    }
  }

  await Promise.all(Array.from({ length: laneCount }, (_, lane) => runLane(lane)))

  const results = resultsByIndex.filter((entry): entry is VisualCaptureResult => entry !== undefined)
  const failures = results.filter((entry) => entry.diff !== undefined && !entry.diff.match)
  const count = (outcome: VisualOutcome) => results.filter((entry) => entry.outcome === outcome).length
  const durationMs = performance.now() - startedAt
  return {
    ok: failures.length === 0,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    compared: count(VisualOutcome.compared),
    updated: count(VisualOutcome.updated),
    captured: count(VisualOutcome.captured),
    durationMs,
    perStateMs: results.length === 0 ? 0 : durationMs / results.length,
    results,
    failures,
  }
}
