import { afterEach, beforeEach, expect, test, vi } from "vitest"

import { createThreeStage } from "@/lib/three-stage"
import type { RunnerFactory } from "@/lib/three-stage-runner"

type Resized = (entries: { contentRect: { width: number; height: number } }[]) => void
type Seen = (entries: { isIntersecting: boolean }[]) => void

let resized: Resized = () => {}
let watchers: { seen: Seen; rootMargin: string | undefined }[] = []
let workers: FakeWorker[] = []

class FakeWorker extends EventTarget {
  sent: unknown[] = []
  constructor() {
    super()
    workers.push(this)
  }
  postMessage(message: unknown) {
    this.sent.push(message)
  }
  says(type: string) {
    this.dispatchEvent(new MessageEvent("message", { data: { type } }))
  }
}

beforeEach(() => {
  resized = () => {}
  watchers = []
  workers = []
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: Resized) {
        resized = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(seen: Seen, options?: { rootMargin?: string }) {
        watchers.push({ seen, rootMargin: options?.rootMargin })
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal("Worker", FakeWorker)
  vi.stubGlobal("OffscreenCanvas", () => {})
  vi.stubGlobal("createImageBitmap", () => Promise.resolve({}))
  vi.stubGlobal("requestIdleCallback", undefined)
  Object.defineProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen", {
    configurable: true,
    value: () => ({}),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  Reflect.deleteProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen")
  document.body.replaceChildren()
})

const noRunner: RunnerFactory<{ turn: number }> = () => null

function stageIn(host: HTMLElement, onRenderer: (webgl: boolean) => void) {
  document.body.append(host)
  return createThreeStage(host, {
    slot: "test-canvas",
    worker: () => new FakeWorker() as unknown as Worker,
    runner: () => Promise.resolve(noRunner),
    state: () => ({ turn: 1 }),
    onRenderer,
  })
}

const measure = () => resized([{ contentRect: { width: 300, height: 200 } }])
const comeNear = () => watchers.find(({ rootMargin }) => rootMargin !== undefined)?.seen([{ isIntersecting: true }])

test("the worker starts as soon as the host is measured and near the viewport, without waiting for quiet input", () => {
  const onRenderer = vi.fn()
  const host = document.createElement("div")
  const stage = stageIn(host, onRenderer)
  measure()
  expect(workers).toHaveLength(0)
  comeNear()
  expect(workers).toHaveLength(1)
  expect(workers[0]?.sent).toMatchObject([
    { type: "start", size: { width: 300, height: 200 } },
    { type: "state", state: { turn: 1 } },
  ])
  expect(host.querySelectorAll("canvas")).toHaveLength(1)
  workers[0]?.says("shown")
  expect(host.dataset.renderer).toBe("webgl")
  expect(onRenderer.mock.calls).toEqual([[true]])
  stage.dispose()
  expect(onRenderer).toHaveBeenCalledOnce()
  expect(host.querySelector("canvas")).toBeNull()
})

test("without WebGL in the worker or on the page it gives up and says so, before any frame", async () => {
  const onRenderer = vi.fn()
  const host = document.createElement("div")
  const stage = stageIn(host, onRenderer)
  measure()
  comeNear()
  workers[0]?.says("unsupported")
  expect(onRenderer).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(400)
  expect(onRenderer.mock.calls).toEqual([[false]])
  expect(host.querySelector("canvas")).toBeNull()
  stage.dispose()
})

test("a lost context gives up once, and the host loses its renderer", () => {
  const onRenderer = vi.fn()
  const host = document.createElement("div")
  const stage = stageIn(host, onRenderer)
  measure()
  comeNear()
  workers[0]?.says("shown")
  workers[0]?.says("lost")
  workers[0]?.says("lost")
  expect(onRenderer.mock.calls).toEqual([[true], [false]])
  expect(host.dataset.renderer).toBeUndefined()
  stage.dispose()
})

test("the setup reaches the runner once, as it starts in the worker or on the page", async () => {
  const host = document.createElement("div")
  document.body.append(host)
  const started = vi.fn<RunnerFactory<{ turn: number }, { room: string }>>(() => null)
  const stage = createThreeStage<{ turn: number }, { room: string }>(host, {
    slot: "test-canvas",
    setup: { room: "tiles" },
    worker: () => new FakeWorker() as unknown as Worker,
    runner: () => Promise.resolve(started),
    state: () => ({ turn: 1 }),
  })
  measure()
  comeNear()
  expect(workers[0]?.sent[0]).toMatchObject({ type: "start", setup: { room: "tiles" } })
  workers[0]?.says("unsupported")
  await vi.advanceTimersByTimeAsync(400)
  expect(started).toHaveBeenCalledOnce()
  expect(started.mock.calls[0]?.[3]).toEqual({ room: "tiles" })
  stage.dispose()
})
