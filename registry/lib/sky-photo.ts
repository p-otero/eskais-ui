import type { SkyPhotoExif } from "@/lib/sky-photo-exif"
import type { SkyMask, Steps } from "@/lib/sky-photo-mask"
import {
  readerAnswer,
  readSkyPhoto,
  type FromReader,
  type ReadPlace,
  type SkyPhotoRead,
  type SkyPhotoWants,
  type ToReader,
} from "@/lib/sky-photo-reader"

/** A photo ready to have its sky replaced: its upright size, its sky and where its horizon most likely is. */
type SkyPhotoAnalysis = {
  width: number
  height: number
  /** Width over height, after the EXIF orientation. */
  aspect: number
  exif: SkyPhotoExif
  mask: SkyMask
  /** The sky as a canvas at the analysis size: opaque where it is sky, feathered at the edges. */
  sky: HTMLCanvasElement
  /** An object URL of a PNG that is opaque where the photo is not sky, for `mask-image`. Freed by `dispose`. */
  foregroundUrl: string
  /** With `clouds`, object URLs of the photo's clouds for `mask-image`: how much cloud covers each pixel, and how lit. */
  clouds: { shadeUrl: string; lightUrl: string } | undefined
  /** With `windows`, an object URL of the window panes to light at night, for `mask-image`. */
  windowsUrl: string | undefined
  /** How long the sky finder took, in ms. */
  analysisMs: number
  /** Frees every object URL above. */
  dispose: () => void
}

type SkyPhotoOptions = {
  /** An image to use as the sky mask instead of finding it: white is sky, black is the foreground. */
  skyMask?: string | Blob | undefined
  /** Also finds the photo's own clouds (`findClouds`). */
  clouds?: boolean | undefined
  /** Also finds windows to light at night (`findWindows`), lighting a seeded share of them. */
  windows?: boolean | undefined
  signal?: AbortSignal | undefined
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const sliceMs = 6

// Perf: finding the sky, its clouds and its windows takes hundreds of ms on a 1024 px photo on a slow device; run in
// slices of a few ms, reading a photo holds no frame or key press for longer than one slice.
async function yielding<T>(steps: Steps<T>, signal: AbortSignal | undefined) {
  let until = performance.now() + sliceMs
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (performance.now() < until) continue
    // oxlint-disable-next-line no-await-in-loop -- each slice waits for the page to take its turn before the next one
    await nextTask()
    signal?.throwIfAborted()
    until = performance.now() + sliceMs
  }
}

async function blobOf(source: string | Blob, signal: AbortSignal | undefined) {
  if (typeof source !== "string") return source
  const response = await fetch(source, { signal })
  if (!response.ok) throw new Error(`The photo couldn't be read: ${String(response.status)} ${response.statusText}`)
  return response.blob()
}

// Perf: these canvases are only written once and then read, encoded or copied, so they stay in memory: a GPU-backed one
// waits on the GPU process for its first context and reads its pixels back for each copy, holding the page.
function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (!context) throw new Error("The photo couldn't be read: no 2D canvas")
  return { canvas, context }
}

const pngOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error("The sky mask couldn't be encoded"))
    }, "image/png")
  })

const pagePlace = (signal: AbortSignal | undefined): ReadPlace<HTMLCanvasElement> => ({
  canvas: canvasOf,
  png: pngOf,
  pace: (steps) => yielding(steps, signal),
  pause: nextTask,
})

const unread = Symbol("unread")

type Reader = { worker: Worker; waiting: Map<number, (answer: FromReader | undefined) => void> }

let reader: Reader | null = null
let lastReadId = 0

/** Ends the worker that reads photos, freeing its memory; a read still in it goes on on the page, and the next one starts another. */
function closeSkyPhotoReader() {
  const closing = reader
  if (!closing) return
  reader = null
  closing.worker.terminate()
  for (const settle of closing.waiting.values()) settle(undefined)
  closing.waiting.clear()
}

// Perf: decoding the photo, reading its pixels and encoding its masks are one browser call each, too long for a slow
// device's frame and impossible to slice, so the whole read runs in a worker where the browser can. The worker stays
// for the next photo: drawing on its canvases opens a GPU channel, and ending it makes the page wait while that channel
// waits out the GPU's queue, which a sky drawing on software GL keeps long.
function startReader(): Reader | null {
  if (reader) return reader
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function") return null
  let worker: Worker
  try {
    worker = new Worker(new URL("./sky-photo-worker.js", import.meta.url), { type: "module" })
  } catch {
    return null
  }
  const started: Reader = { worker, waiting: new Map() }
  worker.addEventListener("message", (event: MessageEvent<FromReader>) => {
    const answer = event.data
    const settle = started.waiting.get(answer.id)
    started.waiting.delete(answer.id)
    if (settle) settle(answer)
    else if (answer.type === readerAnswer.read) answer.read.sky.close()
  })
  const unavailable = () => {
    if (reader === started) closeSkyPhotoReader()
  }
  worker.addEventListener("error", unavailable)
  worker.addEventListener("messageerror", unavailable)
  reader = started
  return started
}

function readInWorker(
  wants: SkyPhotoWants & { photo: Blob; skyMask: Blob | undefined },
  signal: AbortSignal | undefined,
): Promise<SkyPhotoRead<ImageBitmap> | typeof unread> {
  const started = startReader()
  if (!started) return Promise.resolve(unread)
  lastReadId += 1
  const id = lastReadId
  return new Promise<SkyPhotoRead<ImageBitmap> | typeof unread>((resolve, reject) => {
    const aborted = () => {
      started.waiting.delete(id)
      started.worker.postMessage({ type: "cancel", id } satisfies ToReader, [])
      resolve(unread)
    }
    started.waiting.set(id, (answer) => {
      signal?.removeEventListener("abort", aborted)
      if (answer?.type === readerAnswer.read) resolve(answer.read)
      else if (answer?.type === readerAnswer.failed) reject(new Error(answer.message))
      else resolve(unread)
    })
    signal?.addEventListener("abort", aborted)
    started.worker.postMessage({ type: "read", id, ...wants } satisfies ToReader, [])
  })
}

function skyCanvasOf(bitmap: ImageBitmap) {
  const { canvas, context } = canvasOf(bitmap.width, bitmap.height)
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas
}

/**
 * Reads a photo locally (an object URL, a same-origin URL or a `Blob`; nothing is uploaded), its EXIF, and finds its
 * sky, or takes `skyMask` for it. A cross-origin URL needs CORS, since the finder reads its pixels. It reads in a Web
 * Worker where the browser can, and on the page in slices of a few ms otherwise.
 */
async function analyzeSkyPhoto(
  source: string | Blob,
  { skyMask, clouds = false, windows = false, signal }: SkyPhotoOptions = {},
): Promise<SkyPhotoAnalysis> {
  const photo = await blobOf(source, signal)
  const maskBlob = skyMask === undefined ? undefined : await blobOf(skyMask, signal)
  signal?.throwIfAborted()
  const wants: SkyPhotoWants = { clouds, windows }
  const inWorker = await readInWorker({ photo, skyMask: maskBlob, ...wants }, signal)
  signal?.throwIfAborted()
  const read =
    inWorker === unread
      ? await readSkyPhoto(photo, maskBlob, wants, pagePlace(signal))
      : { ...inWorker, sky: skyCanvasOf(inWorker.sky) }
  signal?.throwIfAborted()
  const foregroundUrl = URL.createObjectURL(read.foreground)
  const cloudUrls = read.clouds && {
    shadeUrl: URL.createObjectURL(read.clouds.shade),
    lightUrl: URL.createObjectURL(read.clouds.light),
  }
  const windowsUrl = read.windows && URL.createObjectURL(read.windows)
  const urls = [foregroundUrl, cloudUrls?.shadeUrl, cloudUrls?.lightUrl, windowsUrl]
  return {
    width: read.width,
    height: read.height,
    aspect: read.width / read.height,
    exif: read.exif,
    mask: read.mask,
    sky: read.sky,
    foregroundUrl,
    clouds: cloudUrls,
    windowsUrl,
    analysisMs: read.analysisMs,
    dispose: () => {
      for (const one of urls) if (one) URL.revokeObjectURL(one)
    },
  }
}

export { analyzeSkyPhoto, closeSkyPhotoReader }
export type { SkyPhotoAnalysis, SkyPhotoOptions }
