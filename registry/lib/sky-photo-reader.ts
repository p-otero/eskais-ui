import { readSkyPhotoExif, type SkyPhotoExif } from "@/lib/sky-photo-exif"
import { findCloudsSteps, findWindowsSteps } from "@/lib/sky-photo-features"
import { finished, findSkySteps, rowsPerStep, skyMaskSize, type SkyMask, type Steps } from "@/lib/sky-photo-mask"

/** The 2D context calls the reader makes, on a page's canvas or a worker's OffscreenCanvas alike. */
type Context2D = {
  drawImage: (image: ImageBitmap, dx: number, dy: number) => void
  getImageData: (sx: number, sy: number, sw: number, sh: number) => ImageData
  createImageData: (sw: number, sh: number) => ImageData
  putImageData: (image: ImageData, dx: number, dy: number) => void
}

/** Where a photo is read: the page, in slices between its frames, or a worker, at once. */
type ReadPlace<C> = {
  canvas: (width: number, height: number) => { canvas: C; context: Context2D }
  png: (canvas: C) => Promise<Blob>
  pace: <T>(steps: Steps<T>) => Promise<T>
  /** Lets the page take a turn between two calls that can't be sliced. */
  pause: () => Promise<void>
}

type SkyPhotoWants = { clouds: boolean; windows: boolean }

/** A photo read: its sky as a canvas `C`, and every other mask as a PNG. */
type SkyPhotoRead<C> = {
  width: number
  height: number
  exif: SkyPhotoExif
  mask: SkyMask
  sky: C
  foreground: Blob
  clouds: { shade: Blob; light: Blob } | undefined
  windows: Blob | undefined
  analysisMs: number
}

// Perf: the browser decodes and scales the photo down from its file off the main thread, so only the small copy is
// drawn and read here; scaling a decoded bitmap would copy it on the main thread.
async function pixelsOf<C>(blob: Blob, width: number, height: number, place: ReadPlace<C>) {
  const scaled = await createImageBitmap(blob, {
    imageOrientation: "from-image",
    resizeWidth: width,
    resizeHeight: height,
    resizeQuality: "high",
  })
  await place.pause()
  const { context } = place.canvas(width, height)
  context.drawImage(scaled, 0, 0)
  scaled.close()
  return context.getImageData(0, 0, width, height)
}

function* maskFromImage(image: ImageData): Steps<SkyMask> {
  const { width, height, data } = image
  const alpha = new Uint8ClampedArray(width * height)
  for (let index = 0; index < alpha.length; index++) {
    if (index % (width * rowsPerStep) === 0) yield
    const at = index * 4
    alpha[index] = Math.round(0.299 * data[at]! + 0.587 * data[at + 1]! + 0.114 * data[at + 2]!)
  }
  const skyline = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    let row = 0
    while (row < height && alpha[row * width + x]! >= 128) row++
    skyline[x] = row / height
  }
  const sorted = [...skyline].toSorted((a, b) => a - b)
  return { width, height, alpha, skyline, horizon: sorted[Math.floor(sorted.length * 0.85)] ?? 0.5 }
}

// Spec: the foreground's edge is pulled in a little past the feather's middle, so the old sky's light rim around buildings
// doesn't show against the new sky.
const foregroundAlpha = (sky: number) => Math.max(0, Math.min(255, Math.round((255 - sky) * 1.6 - 115)))

const same = (value: number) => value

function* alphaCanvas<C>(
  place: ReadPlace<C>,
  width: number,
  height: number,
  alpha: Uint8ClampedArray,
  map: (value: number) => number,
): Steps<C> {
  const { canvas, context } = place.canvas(width, height)
  const image = context.createImageData(width, height)
  for (let index = 0; index < alpha.length; index++) {
    if (index % (width * rowsPerStep * 4) === 0) yield
    image.data[index * 4 + 3] = map(alpha[index]!)
  }
  context.putImageData(image, 0, 0)
  return canvas
}

async function alphaPng<C>(place: ReadPlace<C>, width: number, height: number, alpha: Uint8ClampedArray) {
  return place.png(await place.pace(alphaCanvas(place, width, height, alpha, same)))
}

/** Reads a photo's EXIF, finds its sky (or takes `skyMask`'s), and the clouds and windows it `wants`. */
async function readSkyPhoto<C>(
  photo: Blob,
  skyMask: Blob | undefined,
  wants: SkyPhotoWants,
  place: ReadPlace<C>,
): Promise<SkyPhotoRead<C>> {
  const exif = readSkyPhotoExif(await photo.slice(0, 131_072).arrayBuffer())
  const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" })
  const { width, height } = bitmap
  bitmap.close()
  const scale = Math.min(1, skyMaskSize / Math.max(width, height))
  const small = { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
  const started = performance.now()
  const pixels = await pixelsOf(photo, small.width, small.height, place)
  await place.pause()
  const mask = await place.pace(
    skyMask === undefined
      ? findSkySteps(pixels)
      : maskFromImage(await pixelsOf(skyMask, small.width, small.height, place)),
  )
  const analysisMs = performance.now() - started
  const sky = await place.pace(alphaCanvas(place, mask.width, mask.height, mask.alpha, same))
  const foreground = await place.png(
    await place.pace(alphaCanvas(place, mask.width, mask.height, mask.alpha, foregroundAlpha)),
  )
  let clouds: SkyPhotoRead<C>["clouds"]
  if (wants.clouds) {
    const found = await place.pace(findCloudsSteps(pixels, mask))
    clouds = {
      shade: await alphaPng(place, found.width, found.height, found.shade),
      light: await alphaPng(place, found.width, found.height, found.light),
    }
  }
  let windows: Blob | undefined
  if (wants.windows) {
    const found = await place.pace(findWindowsSteps(pixels, mask))
    if (found.lit > 0) windows = await alphaPng(place, found.width, found.height, found.glow)
  }
  return { width, height, exif, mask, sky, foreground, clouds, windows, analysisMs }
}

const readerRequest = { read: "read", cancel: "cancel" } as const
const readerAnswer = { read: "read", failed: "failed", unsupported: "unsupported" } as const

/** What the page sends the reader worker: a photo to read under an `id`, or to stop reading the one under it. */
type ToReader =
  | (SkyPhotoWants & { type: typeof readerRequest.read; id: number; photo: Blob; skyMask: Blob | undefined })
  | { type: typeof readerRequest.cancel; id: number }

/** What the reader answers for a read's `id`: the photo read, with its sky as a bitmap; why it failed; or that it can't read here. */
type FromReader = { id: number } & (
  | { type: typeof readerAnswer.read; read: SkyPhotoRead<ImageBitmap> }
  | { type: typeof readerAnswer.failed; message: string }
  | { type: typeof readerAnswer.unsupported }
)

const answer = (message: FromReader, transfer: Transferable[] = []) => {
  self.postMessage(message, { transfer })
}

const cancelled = new Set<number>()

const readCancelled = () => new Error("The read was cancelled")

function workerPlace(id: number): ReadPlace<OffscreenCanvas> {
  const goOn = () => (cancelled.has(id) ? Promise.reject(readCancelled()) : Promise.resolve())
  return {
    canvas: (width, height) => {
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext("2d", { willReadFrequently: true })
      if (!context) throw new Error("The photo couldn't be read: no 2D canvas")
      return { canvas, context }
    },
    png: async (canvas) => {
      await goOn()
      return canvas.convertToBlob({ type: "image/png" })
    },
    pace: async (steps) => {
      await goOn()
      return finished(steps)
    },
    pause: goOn,
  }
}

const workerCanRead = () =>
  typeof OffscreenCanvas === "function" &&
  typeof createImageBitmap === "function" &&
  new OffscreenCanvas(1, 1).getContext("2d") !== null

/**
 * Serves `readSkyPhoto` from inside a worker: reads each photo it is sent and answers with plain data under the read's
 * id, its buffers and bitmap transferred, and stops a read it is told to cancel at its next step. The worker entry,
 * `sky-photo-worker.js`, only calls this.
 */
function serveSkyPhotoReader() {
  self.addEventListener("message", (event: MessageEvent<ToReader>) => {
    const message = event.data
    if (message.type === readerRequest.cancel) {
      cancelled.add(message.id)
      return
    }
    const { id, photo, skyMask, clouds, windows } = message
    if (!workerCanRead()) {
      answer({ id, type: readerAnswer.unsupported })
      return
    }
    readSkyPhoto(photo, skyMask, { clouds, windows }, workerPlace(id))
      .then(
        (read) => {
          if (cancelled.has(id)) return
          const sky = read.sky.transferToImageBitmap()
          answer({ id, type: readerAnswer.read, read: { ...read, sky } }, [
            read.mask.alpha.buffer,
            read.mask.skyline.buffer,
            sky,
          ])
        },
        (error: unknown) => {
          if (cancelled.has(id)) return
          answer({ id, type: readerAnswer.failed, message: error instanceof Error ? error.message : String(error) })
        },
      )
      .finally(() => cancelled.delete(id))
  })
}

export { readerAnswer, readSkyPhoto, serveSkyPhotoReader }
export type { Context2D, FromReader, ReadPlace, SkyPhotoRead, SkyPhotoWants, ToReader }
