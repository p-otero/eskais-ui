import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { analyzeSkyPhoto } from "@/lib/sky-photo"
import { findSky, type Pixels } from "@/lib/sky-photo-mask"
import { serveSkyPhotoReader, type FromReader, type SkyPhotoRead, type ToReader } from "@/lib/sky-photo-reader"

function skyOverStreet(): Pixels {
  const width = 64
  const height = 48
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const ground = y >= (x < 30 ? 28 : 22)
      data.set(ground ? [70, 72, 80, 255] : [80 + y, 140, 225, 255], at)
    }
  }
  return { data, width, height }
}

const photoPixels = skyOverStreet()
const photo = new Blob(["photo"], { type: "image/jpeg" })
const pixelsOfBlob = new Map<Blob, Pixels>([[photo, photoPixels]])

class FakeBitmap {
  closed = false
  constructor(
    readonly width: number,
    readonly height: number,
    readonly pixels?: Pixels,
  ) {}
  close() {
    this.closed = true
  }
}

class FakeContext {
  drawn: unknown[] = []
  put: { data: Uint8ClampedArray } | undefined
  drawImage(image: unknown) {
    this.drawn.push(image)
  }
  getImageData(_x: number, _y: number, width: number, height: number) {
    const last = this.drawn.at(-1)
    const pixels = last instanceof FakeBitmap ? last.pixels : undefined
    return { data: pixels ? pixels.data.slice() : new Uint8ClampedArray(width * height * 4), width, height }
  }
  createImageData(width: number, height: number) {
    return { data: new Uint8ClampedArray(width * height * 4), width, height }
  }
  putImageData(image: { data: Uint8ClampedArray }) {
    this.put = image
  }
}

const contexts: FakeContext[] = []

function fakeCreateImageBitmap(blob: Blob, options?: { resizeWidth?: number; resizeHeight?: number }) {
  const pixels = pixelsOfBlob.get(blob)
  if (!pixels) return Promise.reject(new Error("The source image could not be decoded."))
  return Promise.resolve(
    new FakeBitmap(options?.resizeWidth ?? pixels.width, options?.resizeHeight ?? pixels.height, pixels),
  )
}

class FakeOffscreenCanvas {
  readonly context = new FakeContext()
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    contexts.push(this.context)
  }
  getContext() {
    return this.context
  }
  convertToBlob() {
    return Promise.resolve(new Blob(["png"], { type: "image/png" }))
  }
  transferToImageBitmap() {
    return new FakeBitmap(this.width, this.height)
  }
}

let urls: string[] = []
let revoked: string[] = []

beforeEach(() => {
  urls = []
  revoked = []
  contexts.length = 0
  vi.stubGlobal("createImageBitmap", fakeCreateImageBitmap)
  Object.assign(URL, {
    createObjectURL: (blob: Blob) => {
      const url = `blob:sky/${String(urls.length)}-${blob.type}`
      urls.push(url)
      return url
    },
    revokeObjectURL: (url: string) => revoked.push(url),
  })
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function getContext(this: HTMLCanvasElement) {
    const context = new FakeContext()
    contexts.push(context)
    return context as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) =>
    callback(new Blob(["png"], { type: "image/png" })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  FakeWorker.last = null
})

class FakeWorker extends EventTarget {
  static last: FakeWorker | null = null
  static answer: ((message: ToReader) => FromReader | null) | null = null
  posted: ToReader[] = []
  terminated = false
  constructor() {
    super()
    FakeWorker.last = this
  }
  postMessage(message: ToReader) {
    this.posted.push(message)
    const answer = FakeWorker.answer?.(message)
    if (answer) queueMicrotask(() => this.dispatchEvent(new MessageEvent("message", { data: answer })))
  }
  fail() {
    this.dispatchEvent(new Event("error"))
  }
  terminate() {
    this.terminated = true
  }
}

function withWorker(answer: ((message: ToReader) => FromReader | null) | null) {
  vi.stubGlobal("Worker", FakeWorker)
  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas)
  FakeWorker.answer = answer
}

const readInWorker = (sky: FakeBitmap): SkyPhotoRead<ImageBitmap> => {
  const mask = findSky(photoPixels)
  return {
    width: 4032,
    height: 3024,
    exif: { focalLength35mm: 26 },
    mask,
    sky: sky as unknown as ImageBitmap,
    foreground: new Blob(["fg"], { type: "image/png" }),
    clouds: undefined,
    windows: new Blob(["windows"], { type: "image/png" }),
    analysisMs: 12,
  }
}

describe("analyzeSkyPhoto in a worker", () => {
  test("sends the photo to a worker, draws the sky it answers into a canvas and makes the object URLs on the page", async () => {
    const sky = new FakeBitmap(64, 48)
    withWorker(() => ({ type: "read", read: readInWorker(sky) }))
    const analysis = await analyzeSkyPhoto(photo, { windows: true })
    const worker = FakeWorker.last
    expect(worker?.posted).toEqual([{ photo, skyMask: undefined, clouds: false, windows: true }])
    expect(worker?.terminated).toBe(true)
    expect(analysis.sky).toBeInstanceOf(HTMLCanvasElement)
    expect([analysis.sky.width, analysis.sky.height]).toEqual([64, 48])
    expect(contexts.at(-1)?.drawn).toEqual([sky])
    expect(sky.closed).toBe(true)
    expect(analysis).toMatchObject({ width: 4032, height: 3024, aspect: 4 / 3, analysisMs: 12, clouds: undefined })
    expect(analysis.exif).toEqual({ focalLength35mm: 26 })
    expect([analysis.foregroundUrl, analysis.windowsUrl]).toEqual(urls)
    analysis.dispose()
    expect(revoked).toEqual(urls)
  })

  test("a photo the worker can't read fails with the worker's reason, without reading it again on the page", async () => {
    withWorker(() => ({ type: "failed", message: "The source image could not be decoded." }))
    await expect(analyzeSkyPhoto(photo)).rejects.toThrow("The source image could not be decoded.")
    expect(contexts).toEqual([])
    expect(FakeWorker.last?.terminated).toBe(true)
  })

  test("aborting stops the worker and rejects with the signal's reason", async () => {
    withWorker(() => null)
    const controller = new AbortController()
    const reading = analyzeSkyPhoto(photo, { signal: controller.signal })
    await vi.waitFor(() => expect(FakeWorker.last?.posted).toHaveLength(1))
    controller.abort(new Error("Another photo was picked"))
    await expect(reading).rejects.toThrow("Another photo was picked")
    expect(FakeWorker.last?.terminated).toBe(true)
    expect(urls).toEqual([])
  })
})

const foundAlpha = findSky(photoPixels).alpha

async function readOnPage() {
  const analysis = await analyzeSkyPhoto(photo, { windows: true })
  expect([analysis.width, analysis.height, analysis.sky.width]).toEqual([64, 48, 64])
  expect(urls[0]).toBe(analysis.foregroundUrl)
  return analysis.mask.alpha
}

describe("analyzeSkyPhoto on the page", () => {
  test("reads in slices on the page where there is no Worker or OffscreenCanvas", async () => {
    vi.stubGlobal("Worker", undefined)
    expect(await readOnPage()).toEqual(foundAlpha)
  })

  test("falls back to the page when the worker can't start", async () => {
    vi.stubGlobal("Worker", function Worker() {
      throw new Error("Blocked by the CSP")
    })
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas)
    expect(await readOnPage()).toEqual(foundAlpha)
  })

  test("falls back to the page when the worker's script fails to load", async () => {
    withWorker(null)
    const reading = readOnPage()
    await vi.waitFor(() => expect(FakeWorker.last?.posted).toHaveLength(1))
    FakeWorker.last?.fail()
    expect(await reading).toEqual(foundAlpha)
    expect(FakeWorker.last?.terminated).toBe(true)
  })

  test("falls back to the page when the worker has no 2D OffscreenCanvas", async () => {
    withWorker(() => ({ type: "unsupported" }))
    expect(await readOnPage()).toEqual(foundAlpha)
  })

  test("a sky mask given as a Blob replaces the finder", async () => {
    vi.stubGlobal("Worker", undefined)
    const maskPixels = { ...photoPixels, data: photoPixels.data.map((_, index) => (index < 64 * 10 * 4 ? 255 : 0)) }
    const skyMask = new Blob(["mask"], { type: "image/png" })
    pixelsOfBlob.set(skyMask, maskPixels)
    const analysis = await analyzeSkyPhoto(photo, { skyMask })
    expect(analysis.mask.alpha[0]).toBe(255)
    expect(analysis.mask.alpha[64 * 20]).toBe(0)
    expect(analysis.mask.skyline[0]).toBeCloseTo(10 / 48)
  })
})

describe("the reader worker", () => {
  const answers: { message: FromReader; transfer: Transferable[] }[] = []
  let served = false

  const ask = async (message: ToReader) => {
    if (!served) {
      serveSkyPhotoReader()
      served = true
    }
    answers.length = 0
    vi.spyOn(self, "postMessage").mockImplementation((answer: FromReader, options?: StructuredSerializeOptions) => {
      answers.push({ message: answer, transfer: options?.transfer ?? [] })
    })
    self.dispatchEvent(new MessageEvent("message", { data: message }))
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    return answers[0]!
  }

  test("reads the photo and answers with plain data, transferring its buffers and the sky's bitmap", async () => {
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas)
    const { message, transfer } = await ask({ photo, skyMask: undefined, clouds: true, windows: true })
    if (message.type !== "read") throw new Error(`The worker should read the photo, not answer ${message.type}`)
    const { read } = message
    expect(read.mask.alpha).toEqual(findSky(photoPixels).alpha)
    expect(read.sky).toBeInstanceOf(FakeBitmap)
    expect(read.foreground).toBeInstanceOf(Blob)
    expect(read.clouds?.shade).toBeInstanceOf(Blob)
    expect(transfer).toEqual([read.mask.alpha.buffer, read.mask.skyline.buffer, read.sky])
  })

  test("answers why when the photo can't be decoded", async () => {
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas)
    const { message } = await ask({ photo: new Blob(["?"]), skyMask: undefined, clouds: false, windows: false })
    expect(message).toEqual({ type: "failed", message: "The source image could not be decoded." })
  })

  test("answers that it can't read where it has no OffscreenCanvas", async () => {
    vi.stubGlobal("OffscreenCanvas", undefined)
    const { message } = await ask({ photo, skyMask: undefined, clouds: false, windows: false })
    expect(message).toEqual({ type: "unsupported" })
  })
})
