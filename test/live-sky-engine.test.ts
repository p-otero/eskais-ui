import { afterEach, expect, test, vi } from "vitest"

import { createSkyEngine, type EngineInput } from "@/components/ui/live-sky-engine"
import type { PhotoLayers } from "@/components/ui/live-sky-photo"

const PHOTO = "photo"

type Posted = { message: { type: string }; transfer: Transferable[] }

class FakeWorker extends EventTarget {
  static last: FakeWorker | null = null
  posted: Posted[] = []
  constructor() {
    super()
    FakeWorker.last = this
  }
  postMessage(message: { type: string }, transfer: Transferable[] = []) {
    this.posted.push({ message, transfer })
  }
  answer(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }))
  }
  terminate() {}
}

class FakeBitmap {
  readonly width = 4
  readonly height = 3
  close() {}
}

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen")
  FakeWorker.last = null
})

const layers = (): PhotoLayers => ({
  image: new FakeBitmap() as unknown as ImageBitmap,
  sky: new FakeBitmap() as unknown as ImageBitmap,
  windows: null,
  aspect: 4 / 3,
})

const input = (id: string, photoLayers: PhotoLayers): EngineInput => ({
  conditions: {} as EngineInput["conditions"],
  location: { latitude: 0, longitude: 0, name: "Here" },
  glass: false,
  photo: { id, layers: photoLayers, view: { heading: 180, fov: 69, horizon: 0.5 } },
})

function workerEngine() {
  vi.stubGlobal("Worker", FakeWorker)
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      readonly width = 0
    },
  )
  Object.defineProperty(HTMLCanvasElement.prototype, "transferControlToOffscreen", {
    configurable: true,
    value: () => ({}),
  })
  const engine = createSkyEngine(document.createElement("div"))
  const worker = FakeWorker.last
  if (!worker) throw new Error("The engine should start a worker")
  return { engine, worker }
}

const photoMessages = (worker: FakeWorker) => worker.posted.filter((posted) => posted.message.type === PHOTO)

test("a photo's bitmaps are transferred to the worker that draws them, not copied on the main thread", () => {
  const { engine, worker } = workerEngine()
  worker.answer({ type: "ready", renderer: "webgl" })
  const photo = layers()
  engine.update(input("cebu", photo))
  expect(photoMessages(worker).map((posted) => posted.transfer)).toEqual([[photo.image, photo.sky]])
  engine.dispose()
})

test("a photo sent before the worker is ready is copied, so the page can still draw it if the worker fails", () => {
  const { engine, worker } = workerEngine()
  const photo = layers()
  engine.update(input("cebu", photo))
  expect(photoMessages(worker).map((posted) => posted.transfer)).toEqual([[]])
  engine.dispose()
})
