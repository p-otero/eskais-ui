// Spec: @vitest-environment node

import { deflateSync } from "node:zlib"
import { describe, expect, test } from "vitest"

import { TEST_HARNESS_KEY } from "../../src/controller/harness-types.ts"
import type { HarnessPage, HarnessPageCall } from "../../src/testing/browser-harness.ts"
import { comparePng, PngDiffKind } from "../../src/testing/png-diff.ts"
import {
  appearanceVariants,
  runVisualMatrix,
  type VisualBaselineStore,
  VisualMode,
  VisualOutcome,
} from "../../src/testing/visual-matrix.ts"

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.byteLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.byteLength)
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index)
  out.set(data, 8)
  view.setUint32(8 + data.byteLength, crc32(out.subarray(4, 8 + data.byteLength)))
  return out
}

function solidPng(width: number, height: number, rgba: [number, number, number, number]): Uint8Array {
  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = width * 4
  const raw = new Uint8Array(height * (stride + 1))
  for (let row = 0; row < height; row += 1) {
    raw[row * (stride + 1)] = 0
    for (let col = 0; col < width; col += 1) {
      const start = row * (stride + 1) + 1 + col * 4
      raw[start] = rgba[0]
      raw[start + 1] = rgba[1]
      raw[start + 2] = rgba[2]
      raw[start + 3] = rgba[3]
    }
  }
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const compressed = new Uint8Array(deflateSync(raw))
  const parts = [sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", compressed), pngChunk("IEND", new Uint8Array(0))]
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const merged = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    merged.set(part, offset)
    offset += part.byteLength
  }
  return merged
}

describe("comparePng", () => {
  test("distinguishes identical, within-tolerance, pixel-diff and size-mismatch PNGs", async () => {
    const red = solidPng(4, 4, [200, 10, 10, 255])
    const redAlmost = solidPng(4, 4, [201, 10, 10, 255])
    const blue = solidPng(4, 4, [10, 10, 220, 255])
    const taller = solidPng(4, 6, [200, 10, 10, 255])

    expect(await comparePng(red, red)).toEqual({
      match: true,
      kind: PngDiffKind.identical,
      diffPixels: 0,
      totalPixels: 16,
      diffRatio: 0,
      width: 4,
      height: 4,
    })

    expect(await comparePng(redAlmost, red, { maxChannelDelta: 2 })).toMatchObject({
      match: true,
      kind: PngDiffKind.withinTolerance,
      diffPixels: 0,
    })

    expect(await comparePng(blue, red, { maxChannelDelta: 2, maxDiffRatio: 0.01 })).toMatchObject({
      match: false,
      kind: PngDiffKind.pixelDiff,
      diffPixels: 16,
      diffRatio: 1,
    })

    expect(await comparePng(taller, red)).toMatchObject({
      match: false,
      kind: PngDiffKind.sizeMismatch,
      diffRatio: 1,
    })
  })
})

describe("appearanceVariants and runVisualMatrix", () => {
  test("generates Cartesian appearance variants with readable names", () => {
    const variants = appearanceVariants({
      dark: [false, true],
      densities: ["default", "compact"],
      radii: ["none", "lg"],
    })
    expect(variants).toHaveLength(8)
    expect(variants[0]).toEqual({
      id: "light-default-none",
      appearance: { dark: false, density: "default", radius: "none" },
    })
    expect(variants.at(-1)).toEqual({
      id: "dark-compact-lg",
      appearance: { dark: true, density: "compact", radius: "lg" },
    })
  })

  test("distributes screens across parallel lanes, writes baselines, verifies matches and reports regressions", async () => {
    const store = new Map<string, Uint8Array>()
    const baselines: VisualBaselineStore = {
      read: (name) => Promise.resolve(store.get(name)),
      write: (name, bytes) => {
        store.set(name, bytes)
        return Promise.resolve()
      },
    }

    let regressRoute: string | undefined
    const openedLanes: number[] = []
    let closedTabs = 0

    const openTab = (lane: number) => {
      openedLanes.push(lane)
      let currentRoute = "/"
      let currentDark = false
      const cdp = {
        send: () => {
          const isRegressed = currentRoute === regressRoute && currentDark
          const color: [number, number, number, number] = isRegressed
            ? [255, 0, 0, 255]
            : [currentDark ? 20 : 240, currentRoute.length * 10, 128, 255]
          const bytes = solidPng(4, 4, color)
          let binary = ""
          for (const byte of bytes) binary += String.fromCharCode(byte)
          return Promise.resolve({ data: btoa(binary) })
        },
        detach: () => Promise.resolve(),
      }
      const page: HarnessPage = {
        evaluate: (_fn: (call: HarnessPageCall) => Promise<unknown>, call: HarnessPageCall) => {
          if (call.kind === "reset" && call.options.route !== undefined) currentRoute = call.options.route
          if (call.kind === "appearance" && call.appearance.dark !== undefined) currentDark = call.appearance.dark
          return Promise.resolve(null)
        },
        context: () => ({ newCDPSession: () => Promise.resolve(cdp) }),
      }
      Reflect.set(globalThis, TEST_HARNESS_KEY, { reset: () => Promise.resolve(), settled: () => Promise.resolve() })
      return Promise.resolve({
        page,
        close: () => {
          closedTabs += 1
          return Promise.resolve()
        },
      })
    }

    const screens = [
      { id: "customers", route: "/customers" },
      { id: "orders", route: "/orders" },
      { id: "dashboard", route: "/dashboard" },
    ]
    const variants = appearanceVariants({ dark: [false, true] })

    const updated = await runVisualMatrix({
      screens,
      variants,
      lanes: 2,
      openTab,
      baselines,
      mode: VisualMode.update,
      capture: { waitFrame: false },
    })
    expect(updated.ok).toBe(true)
    expect(updated.total).toBe(6)
    expect(updated.updated).toBe(6)
    expect(openedLanes).toEqual([0, 1])
    expect(closedTabs).toBe(2)

    const verified = await runVisualMatrix({
      screens,
      variants,
      lanes: 2,
      openTab,
      baselines,
      capture: { waitFrame: false },
    })
    expect(verified.ok).toBe(true)
    expect(verified.passed).toBe(6)
    expect(verified.failed).toBe(0)

    regressRoute = "/orders"
    const regressed = await runVisualMatrix({
      screens,
      variants,
      lanes: 2,
      openTab,
      baselines,
      capture: { waitFrame: false },
    })
    expect(regressed.ok).toBe(false)
    expect(regressed.failed).toBe(1)
    expect(regressed.failures[0]?.name).toBe("orders--dark")
    expect(regressed.failures[0]?.diff?.kind).toBe(PngDiffKind.pixelDiff)
    Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
  })

  test("fails a capture with no baseline unless it updates or only captures, and says which it did", async () => {
    let closedTabs = 0
    const cdp = {
      send: () => {
        let binary = ""
        for (const byte of solidPng(2, 2, [10, 20, 30, 255])) binary += String.fromCharCode(byte)
        return Promise.resolve({ data: btoa(binary) })
      },
      detach: () => Promise.resolve(),
    }
    const openTab = () => {
      Reflect.set(globalThis, TEST_HARNESS_KEY, { reset: () => Promise.resolve(), settled: () => Promise.resolve() })
      const page: HarnessPage = {
        evaluate: () => Promise.resolve(null),
        context: () => ({ newCDPSession: () => Promise.resolve(cdp) }),
      }
      return Promise.resolve({
        page,
        close: () => {
          closedTabs += 1
          return Promise.resolve()
        },
      })
    }
    const matrix = {
      screens: [{ id: "home", route: "/" }],
      variants: [{ id: "standard", appearance: {} }],
      openTab,
      capture: { waitFrame: false },
    }

    const withoutStore = await runVisualMatrix(matrix)
    expect(withoutStore.ok).toBe(false)
    expect(withoutStore.failures[0]?.diff?.kind).toBe(PngDiffKind.missingBaseline)
    expect(withoutStore.results[0]?.outcome).toBe(VisualOutcome.compared)

    const store = new Map<string, Uint8Array>()
    const baselines: VisualBaselineStore = {
      read: (name) => Promise.resolve(store.get(name)),
      write: (name, bytes) => {
        store.set(name, bytes)
        return Promise.resolve()
      },
    }
    const missing = await runVisualMatrix({ ...matrix, baselines })
    expect(missing.ok).toBe(false)
    expect(missing.failures[0]?.diff?.kind).toBe(PngDiffKind.missingBaseline)

    const captured = await runVisualMatrix({ ...matrix, mode: VisualMode.capture })
    expect(captured).toMatchObject({ ok: true, captured: 1, compared: 0, updated: 0 })
    expect(captured.results[0]?.outcome).toBe(VisualOutcome.captured)

    const updated = await runVisualMatrix({ ...matrix, baselines, mode: VisualMode.update })
    expect(updated).toMatchObject({ ok: true, updated: 1, compared: 0 })
    const compared = await runVisualMatrix({ ...matrix, baselines })
    expect(compared).toMatchObject({ ok: true, compared: 1, passed: 1 })

    await expect(runVisualMatrix({ ...matrix, mode: VisualMode.update })).rejects.toThrow(/needs a `baselines` store/u)
    expect(closedTabs).toBe(5)
    Reflect.deleteProperty(globalThis, TEST_HARNESS_KEY)
  })
})
