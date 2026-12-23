import { cleanup, render, waitFor } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { createParts } from "@ui-sdk/react/primitive"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import type { DjEngine } from "@/components/ui/dj-booth-engine"
import { djBooth } from "@/components/ui/dj-booth-primitive"
import { createBoothRecorder, fileName } from "@/components/ui/dj-booth-recorder"

const { Root } = createParts(djBooth, { root: "div" })

const agent = createAgent()

class FakeMediaRecorder extends EventTarget {
  static supported = new Set(["audio/webm;codecs=opus", "audio/webm"])
  static isTypeSupported = (type: string) => FakeMediaRecorder.supported.has(type)
  static last: FakeMediaRecorder | null = null
  state: RecordingState = "inactive"
  readonly mimeType: string
  constructor(
    readonly stream: MediaStream,
    options?: { mimeType?: string },
  ) {
    super()
    this.mimeType = options?.mimeType ?? ""
    FakeMediaRecorder.last = this
  }
  start() {
    this.state = "recording"
  }
  stop() {
    this.state = "inactive"
    const data = new Event("dataavailable")
    Object.assign(data, { data: new Blob(["sound"], { type: this.mimeType }) })
    this.dispatchEvent(data)
    this.dispatchEvent(new Event("stop"))
  }
}

function fakeEngine(state: AudioContextState = "running") {
  const close = vi.fn()
  const engine = {
    context: { state },
    now: () => 10,
    read: () => 0,
    deck: () => ({ track: null, needleDown: false }),
    beat: () => null,
    listen: () => ({ peak: -120, low: -120, mid: -120, high: -120, limiting: 0 }),
    tap: vi.fn(() => ({ stream: {} as MediaStream, close })),
  }
  return { engine: engine as unknown as DjEngine, tap: engine.tap, close }
}

beforeEach(() => {
  vi.stubGlobal("MediaRecorder", FakeMediaRecorder)
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:set"), revokeObjectURL: vi.fn() }))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  FakeMediaRecorder.supported = new Set(["audio/webm;codecs=opus", "audio/webm"])
})

describe("the booth's recorder", () => {
  test("names the file after the day and time the set started", () => {
    expect(fileName(new Date(2026, 11, 18, 21, 5), "m4a")).toBe("dj-booth-set-2026-12-18-2105.m4a")
  })

  test("records AAC in MP4 where the browser can, and Opus in WebM otherwise", () => {
    const { engine } = fakeEngine()
    const recorder = createBoothRecorder()
    recorder.start(engine)
    expect(FakeMediaRecorder.last?.mimeType).toBe("audio/webm;codecs=opus")
    recorder.stop()

    FakeMediaRecorder.supported.add("audio/mp4;codecs=mp4a.40.2")
    recorder.start(engine)
    expect(FakeMediaRecorder.last?.mimeType).toBe("audio/mp4;codecs=mp4a.40.2")
    recorder.stop()
    expect(recorder.state().recording?.name).toMatch(/^dj-booth-set-\d{4}-\d{2}-\d{2}-\d{4}\.m4a$/)
  })

  test("taps the master while it records, and leaves a file to download when it stops", () => {
    const { engine, tap, close } = fakeEngine()
    const recorder = createBoothRecorder()
    const changed = vi.fn()
    recorder.subscribe(changed)

    expect(recorder.stop()).toBe(false)
    expect(recorder.start(engine)).toBe(true)
    expect(recorder.start(engine)).toBe(false)
    expect(tap).toHaveBeenCalledTimes(1)
    expect(recorder.state()).toMatchObject({ phase: "recording", recording: null })

    expect(recorder.stop()).toBe(true)
    expect(close).toHaveBeenCalled()
    expect(recorder.state()).toMatchObject({ phase: "idle", recording: { url: "blob:set" } })
    expect(changed).toHaveBeenCalledTimes(2)
  })

  test("still records after a dispose, as a remounted booth needs", () => {
    const { engine } = fakeEngine()
    const recorder = createBoothRecorder()
    const changed = vi.fn()
    recorder.subscribe(changed)
    recorder.start(engine)
    recorder.dispose()
    expect(recorder.state()).toEqual({ phase: "idle", recording: null })

    expect(recorder.start(engine)).toBe(true)
    recorder.stop()
    expect(recorder.state().recording?.url).toBe("blob:set")
    expect(changed).toHaveBeenCalledTimes(4)
  })
})

async function step(action: string) {
  return agent.act({ steps: [{ ref: "Booth", action }] })
}

async function fails(message: string, action: string) {
  const result = await step(action)
  expect(result.ok, action).toBe(false)
  expect(result.error?.message).toContain(message)
}

async function mount(engine: DjEngine, recorder = createBoothRecorder()) {
  render(<Root aria-label="Booth" engine={engine} crate={[]} recorder={recorder} />)
  await waitFor(() => expect(agent.snapshot().some((each) => each.label === "Booth")).toBe(true))
  return recorder
}

const recording = () => {
  const value = agent.snapshot().find((each) => each.label === "Booth")?.value
  return value && typeof value === "object" && "recording" in value ? value.recording : undefined
}

describe("an agent records the set", () => {
  test("starts and stops a recording, and the booth's value says so", async () => {
    const { engine } = fakeEngine()
    const recorder = await mount(engine)

    const started = await step("startRecording")
    expect(started.ok, started.error?.message).toBe(true)
    expect(recorder.state().phase).toBe("recording")
    await waitFor(() => expect(recording()).toMatchObject({ on: true }))

    const stopped = await step("stopRecording")
    expect(stopped.ok, stopped.error?.message).toBe(true)
    expect(stopped.steps[0]?.result).toContain("ready to download")
    expect(recorder.state()).toMatchObject({ phase: "idle", recording: { url: "blob:set" } })
  })

  test("a recording that can't start or stop fails the step with why, and nothing changes", async () => {
    const { engine } = fakeEngine()
    const recorder = await mount(engine)
    await fails("nothing is recording", "stopRecording")

    await step("startRecording")
    await fails("stop the recording first", "startRecording")
    expect(recorder.state().phase).toBe("recording")
  })

  test("there's nothing to record before the sound is on, or in a browser that can't record", async () => {
    const { engine, tap } = fakeEngine("suspended")
    await mount(engine)
    await fails("press the power button", "startRecording")
    expect(tap).not.toHaveBeenCalled()

    cleanup()
    vi.stubGlobal("MediaRecorder", undefined)
    await mount(fakeEngine().engine)
    await fails("can't record", "startRecording")
  })
})
