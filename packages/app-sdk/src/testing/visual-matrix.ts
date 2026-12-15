import {
  browserHarness,
  type BrowserAppearance,
  type BrowserHarness,
  type BrowserHarnessOptions,
  type FastCaptureOptions,
  type HarnessPage,
} from "./browser-harness.ts"
import { comparePng, PngDiffKind, type PngDiffOptions, type PngDiffResult } from "./png-diff.ts"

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
  /** Optional baseline store for comparing or updating reference PNGs. */
  baselines?: VisualBaselineStore | undefined
  /** Overwrites baselines with the freshly captured screenshots. */
  updateBaselines?: boolean | undefined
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
  updated: number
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
 * Builds the Cartesian product of appearance axes into named `VisualVariant` entries for `runVisualMatrix`.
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

async function evaluateBaseline(
  name: string,
  actual: Uint8Array,
  baselines: VisualBaselineStore | undefined,
  updateBaselines: boolean,
  diffOptions: PngDiffOptions | undefined,
): Promise<PngDiffResult | undefined> {
  if (baselines === undefined) return undefined
  if (updateBaselines) {
    await baselines.write(name, actual)
    return {
      match: true,
      kind: PngDiffKind.updated,
      diffPixels: 0,
      totalPixels: 0,
      diffRatio: 0,
      width: 0,
      height: 0,
    }
  }
  const expected = await baselines.read(name)
  if (expected === undefined) {
    return {
      match: false,
      kind: PngDiffKind.missingBaseline,
      diffPixels: 0,
      totalPixels: 0,
      diffRatio: 1,
      width: 0,
      height: 0,
    }
  }
  return comparePng(actual, expected, diffOptions)
}

/**
 * Runs a visual matrix (`screens × variants`) across `lanes` parallel isolated browser tabs using `browserHarness`.
 * Each tab navigates once per screen and sweeps every appearance variant in place with fast CDP captures.
 */
export async function runVisualMatrix(options: VisualMatrixOptions): Promise<VisualMatrixReport> {
  const startedAt = performance.now()
  const { screens, variants } = options
  if (screens.length === 0 || variants.length === 0) {
    return {
      ok: true,
      total: 0,
      passed: 0,
      failed: 0,
      updated: 0,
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
          const diff = await evaluateBaseline(
            name,
            bytes,
            options.baselines,
            options.updateBaselines === true,
            options.diff,
          )
          const entry: VisualCaptureResult = {
            name,
            screen: screen.id,
            variant: variant.id,
            bytes: bytes.byteLength,
            durationMs: performance.now() - stateStart,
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
  const updated = results.filter((entry) => entry.diff?.kind === PngDiffKind.updated).length
  const durationMs = performance.now() - startedAt
  return {
    ok: failures.length === 0,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    updated,
    durationMs,
    perStateMs: results.length === 0 ? 0 : durationMs / results.length,
    results,
    failures,
  }
}
