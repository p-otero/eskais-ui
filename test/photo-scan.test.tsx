import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { Character, ScanEvent, ScanOptions } from "@eskais/character"
import { initialScanState, reduceScan } from "@eskais/character/react"
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { PhotoError, readPhoto, type Photo } from "../apps/site/src/examples/model-scan/photo"
import { PhotoScan } from "../apps/site/src/examples/model-scan/photo-scan"
import { errorMessages, toModelScanProps } from "../apps/site/src/examples/model-scan/scan-props"

const engine = vi.hoisted(() => ({
  imported: 0,
  created: [] as object[],
  scans: [] as { input: object; options: ScanOptions }[],
  restyles: [] as object[],
  disposed: 0,
  script: [] as ScanEvent[],
  hold: undefined as Promise<void> | undefined,
}))

vi.mock("@eskais/character", () => {
  engine.imported += 1
  return {
    createScanEngine: (options: object) => {
      engine.created.push(options)
      return {
        async *scan(input: object, scanOptions: ScanOptions) {
          engine.scans.push({ input, options: scanOptions })
          for (const event of engine.script) {
            yield event
            await engine.hold
            scanOptions.signal?.throwIfAborted()
          }
        },
        restyle: (character: Character, look: { style: string }) => {
          engine.restyles.push(look)
          return Promise.resolve({ ...character, look: { ...character.look, style: look.style } })
        },
        dispose: () => {
          engine.disposed += 1
        },
      }
    },
  }
})
vi.mock("../apps/site/src/examples/model-scan/photo", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPhoto: vi.fn(),
}))
vi.mock("@/components/ui/model-viewer-scene", () => import("./fixtures/model/fake-scene"))
vi.mock("@/components/ui/model-scan-intro", () => import("./fixtures/model/fake-intro"))

const photoOf = (name: string, width = 600, height = 800): Photo => ({
  blob: new Blob([name]),
  url: `blob:${name}`,
  width,
  height,
})

const character = {
  glb: new Uint8Array([1, 2, 3]),
  targetNames: ["body.pc00"],
  weights: new Float32Array([0.5]),
  look: { style: "soft-toon" },
  quality: { face: 1, body: null, warnings: ["The face fit is loose."] },
} as unknown as Character

const landmarks: ScanEvent = { type: "landmarks", source: "face", points: new Float32Array([0.5, 0.5]), aspect: 0.75 }
const model: ScanEvent = { type: "model", glb: new Uint8Array([9]), targetNames: ["body.pc00"] }
const script: ScanEvent[] = [
  { type: "stage", stage: "load" },
  { type: "download", loaded: 12_000_000, total: 34_000_000 },
  { type: "stage", stage: "load", ms: 5 },
  { type: "stage", stage: "detect-face" },
  { type: "stage", stage: "export" },
  model,
  { type: "done", character },
]

const reduced = (...events: ScanEvent[]) =>
  events.reduce(
    (state, event) => reduceScan(state, { type: "event", event }),
    reduceScan(initialScanState, { type: "start" }),
  )

const revoked: string[] = []
const agent = createAgent()

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({ getExtension: () => null })) as never
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never
})

beforeEach(() => {
  Object.assign(engine, { created: [], scans: [], restyles: [], disposed: 0, script, hold: undefined })
  revoked.length = 0
  URL.createObjectURL = vi.fn(() => "blob:download")
  URL.revokeObjectURL = (url) => void revoked.push(url)
  vi.mocked(readPhoto).mockImplementation((file) => Promise.resolve(photoOf(file.name)))
})

afterEach(() => {
  vi.useRealTimers()
})

const fileInputs = (container: HTMLElement) => [...container.querySelectorAll<HTMLInputElement>("input[type=file]")]

async function chooseFace(container: HTMLElement, file = new File(["x"], "face.jpg", { type: "image/jpeg" })) {
  const [input] = fileInputs(container)
  if (!input) throw new Error("no file input")
  await userEvent.upload(input, file, { applyAccept: false, pointerEventsCheck: 0 })
}

const start = () => userEvent.click(screen.getByRole("button", { name: "Make my character" }))

describe("the engine's state as ModelScan's props", () => {
  const photos = { face: photoOf("face"), body: photoOf("body", 540, 960) }

  test("each photo shows with its own landmarks and mask", () => {
    const mask: ScanEvent = { type: "mask", source: "face", width: 1, height: 1, data: new Uint8Array([255]) }
    const face = toModelScanProps(reduced({ type: "stage", stage: "detect-face" }, landmarks, mask), photos)
    expect(face).toMatchObject({
      src: "blob:face",
      stage: "detecting",
      statusText: "Finding your face",
      points: [{ source: "face" }],
      masks: [{ source: "face", width: 1 }],
    })
    const body = toModelScanProps(reduced(landmarks, mask, { ...landmarks, source: "body" }), photos)
    expect(body).toMatchObject({ src: "blob:body", points: [{ source: "body" }], masks: undefined })
    expect(toModelScanProps(reduced(landmarks, model), photos)).toMatchObject({ src: "blob:body", stage: "building" })
    expect(toModelScanProps(reduced(landmarks, model), { face: photos.face }).src).toBe("blob:face")
  })

  test("the download is the progress, in megabytes; then weights refine and the character is ready", () => {
    const loading = reduced({ type: "stage", stage: "load" }, { type: "download", loaded: 17e6, total: 34e6 })
    expect(toModelScanProps(loading, photos)).toMatchObject({
      stage: "detecting",
      progress: 0.5,
      statusText: "Downloading 17 of 34 MB",
    })
    const refining = reduced(model, { type: "progress", value: 0.4, weights: new Float32Array([0.1]) })
    expect(toModelScanProps(refining, photos)).toMatchObject({ stage: "refining", progress: 0.4 })
    const done = toModelScanProps(reduced(model, { type: "done", character }), photos)
    expect(done).toMatchObject({ stage: "ready", model: character, progress: undefined, statusText: undefined })
  })

  test("every error code has its own words, and an unknown one the general ones", () => {
    const codes = Object.keys(errorMessages) as (keyof typeof errorMessages)[]
    for (const code of codes) {
      const failed = toModelScanProps(reduced({ type: "error", error: { code, message: "for logs" } }), photos)
      expect(failed).toMatchObject({ stage: "error", error: errorMessages[code] })
    }
    const unknown = reduceScan(initialScanState, { type: "error", error: new Error("?") })
    expect(toModelScanProps(unknown, photos).error).toBe(errorMessages.internal)
  })
})

describe("scanning a photo", () => {
  test("nothing of the engine is imported before the start; then it scans, restyles and frees everything", async () => {
    const { container, unmount } = render(<PhotoScan />)
    expect(screen.getByRole("list", { name: "Before you start" }).textContent).toMatch(/never uploaded/)
    await chooseFace(container)
    await screen.findByRole("button", { name: "Make my character" })
    expect(engine.imported).toBe(0)
    await start()
    expect(await screen.findByText("The face fit is loose.", {}, { timeout: 4000 })).toBeTruthy()
    expect(engine.imported).toBe(1)
    expect(engine.scans[0]?.options.look).toEqual({ style: "soft-toon" })
    await userEvent.click(await screen.findByRole("radio", { name: "Clay" }))
    await waitFor(() => expect(engine.restyles).toEqual([{ style: "clay" }]))
    expect(engine.disposed).toBe(0)
    unmount()
    expect(engine.disposed).toBe(1)
    expect(revoked).toContain("blob:face.jpg")
  })

  test("cancelling aborts the scan and goes back to the photo, and a new run can start", async () => {
    const held = Promise.withResolvers<void>()
    engine.hold = held.promise
    const { container } = render(<PhotoScan />)
    await chooseFace(container)
    await start()
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }))
    expect(engine.scans[0]?.options.signal?.aborted).toBe(true)
    expect(await screen.findByRole("button", { name: "Make my character" })).toBeTruthy()
    engine.hold = undefined
    await act(async () => held.resolve())
    expect(screen.getByRole("button", { name: "Make my character" })).toBeTruthy()
    await start()
    await waitFor(() => expect(engine.scans).toHaveLength(2))
    expect(engine.created).toHaveLength(1)
  })

  test("leaving mid-scan aborts it and disposes the engine", async () => {
    engine.hold = new Promise(() => {})
    const { container, unmount } = render(<PhotoScan />)
    await chooseFace(container)
    await start()
    await waitFor(() => expect(engine.scans).toHaveLength(1))
    unmount()
    expect(engine.scans[0]?.options.signal?.aborted).toBe(true)
    expect(engine.disposed).toBe(1)
  })

  test("an error offers Try again, except where a new run can't help", async () => {
    engine.script = [{ type: "error", error: { code: "no-face", message: "" } }]
    const { container } = render(<PhotoScan />)
    await chooseFace(container)
    await start()
    expect(await screen.findByText(errorMessages["no-face"])).toBeTruthy()
    engine.script = [{ type: "error", error: { code: "webgl2-unavailable", message: "" } }]
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText(errorMessages["webgl2-unavailable"])).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(screen.getByRole("button", { name: "Start over" })).toBeTruthy()
  })

  test("offline, a first scan says so before importing anything", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    const { container } = render(<PhotoScan />)
    await chooseFace(container)
    await start()
    expect((await screen.findAllByText(errorMessages.offline)).length).toBeGreaterThan(0)
    expect(engine.created).toHaveLength(0)
    vi.restoreAllMocks()
  })

  test("a photo it can't take says why, and removing one revokes it", async () => {
    const { container } = render(<PhotoScan />)
    await chooseFace(container, new File(["x"], "IMG_1.HEIC", { type: "image/heic" }))
    expect((await screen.findByRole("alert")).textContent).toMatch(/HEIC/)
    vi.mocked(readPhoto).mockRejectedValueOnce(new PhotoError("too-large"))
    await chooseFace(container)
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/too large/))
    await chooseFace(container)
    await userEvent.click(await screen.findByRole("button", { name: "Remove: Face photo" }))
    expect(revoked).toEqual(["blob:face.jpg"])
    expect(screen.queryByText(/too large/)).toBeNull()
    expect(screen.getByRole("group", { name: "Scan your photo" })).toBe(document.activeElement)
  })

  test("agents find the photo inputs by name and start the scan", async () => {
    const { container } = render(<PhotoScan />)
    expect(JSON.stringify(agent.snapshot())).toContain("Choose a photo: Face photo")
    await chooseFace(container)
    await screen.findByRole("button", { name: "Make my character" })
    const ref = agent.snapshot().find((entry) => entry.component === "model-scan")?.ref ?? ""
    expect((await agent.act({ steps: [{ ref, action: "start" }] })).ok).toBe(true)
    await waitFor(() => expect(engine.scans).toHaveLength(1))
  })
})
