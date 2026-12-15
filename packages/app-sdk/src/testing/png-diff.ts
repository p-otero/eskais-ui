export const PngDiffKind = {
  identical: "identical",
  withinTolerance: "within-tolerance",
  pixelDiff: "pixel-diff",
  sizeMismatch: "size-mismatch",
  missingBaseline: "missing-baseline",
  updated: "updated",
} as const
export type PngDiffKind = (typeof PngDiffKind)[keyof typeof PngDiffKind]

export type PngDiffOptions = {
  /** Maximum per-channel (R/G/B/A) delta ignored as subpixel/anti-aliasing noise (0–255, default `2`). */
  maxChannelDelta?: number | undefined
  /** Maximum fraction of pixels allowed to exceed `maxChannelDelta` (0–1, default `0.001`). */
  maxDiffRatio?: number | undefined
}

export type PngDiffResult = {
  match: boolean
  kind: PngDiffKind
  diffPixels: number
  totalPixels: number
  diffRatio: number
  width: number
  height: number
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** Constant-allocation exact equality check for two byte buffers. */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false
  for (let index = 0; index < a.byteLength; index += 1) {
    if (a[index] !== b[index]) return false
  }
  return true
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) * 0x1000000 +
    (((bytes[offset + 1] ?? 0) << 16) | ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0))
  )
}

function chunkType(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0)
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.byteLength
  const merged = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    merged.set(part, offset)
    offset += part.byteLength
  }
  return merged
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream("deflate")
  const writer = stream.writable.getWriter()
  const copy = new Uint8Array(compressed.byteLength)
  copy.set(compressed)
  const writing = writer.write(copy).then(() => writer.close())
  const reader = stream.readable.getReader()
  const chunks: Uint8Array[] = []
  const readAll = async (): Promise<void> => {
    const step = await reader.read()
    if (step.done) return
    chunks.push(step.value)
    await readAll()
  }
  await Promise.all([writing, readAll()])
  return concatBytes(chunks)
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

type DecodedPng = {
  width: number
  height: number
  channels: number
  pixels: Uint8Array
}

function channelsForColorType(colorType: number): number {
  switch (colorType) {
    case 0:
      return 1
    case 2:
      return 3
    case 4:
      return 2
    case 6:
      return 4
    default:
      throw new TypeError(`Unsupported PNG color type ${String(colorType)} for pixel diffing.`)
  }
}

async function decodePng(bytes: Uint8Array): Promise<DecodedPng> {
  if (bytes.byteLength < 33 || !PNG_SIGNATURE.every((value, index) => bytes[index] === value)) {
    throw new TypeError("Input is not a valid PNG buffer.")
  }
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  const idatParts: Uint8Array[] = []

  let offset = 8
  while (offset + 12 <= bytes.byteLength) {
    const length = readUint32BE(bytes, offset)
    const type = chunkType(bytes, offset + 4)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > bytes.byteLength) break
    if (type === "IHDR") {
      width = readUint32BE(bytes, dataStart)
      height = readUint32BE(bytes, dataStart + 4)
      bitDepth = bytes[dataStart + 8] ?? 0
      colorType = bytes[dataStart + 9] ?? 0
      interlace = bytes[dataStart + 12] ?? 0
    } else if (type === "IDAT") {
      idatParts.push(bytes.subarray(dataStart, dataEnd))
    } else if (type === "IEND") {
      break
    }
    offset = dataEnd + 4
  }

  if (width === 0 || height === 0 || bitDepth !== 8 || interlace !== 0) {
    throw new TypeError(
      `Unsupported PNG format (${String(width)}x${String(height)}, bitDepth=${String(bitDepth)}, interlace=${String(interlace)}).`,
    )
  }

  const channels = channelsForColorType(colorType)
  const stride = width * channels
  const raw = await inflateZlib(concatBytes(idatParts))
  const pixels = new Uint8Array(height * stride)

  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)] ?? 0
    const srcStart = row * (stride + 1) + 1
    const dstStart = row * stride
    const prevStart = (row - 1) * stride
    for (let col = 0; col < stride; col += 1) {
      const x = raw[srcStart + col] ?? 0
      const a = col >= channels ? (pixels[dstStart + col - channels] ?? 0) : 0
      const b = row > 0 ? (pixels[prevStart + col] ?? 0) : 0
      const c = row > 0 && col >= channels ? (pixels[prevStart + col - channels] ?? 0) : 0
      let value = x
      if (filter === 1) value = (x + a) & 0xff
      else if (filter === 2) value = (x + b) & 0xff
      else if (filter === 3) value = (x + ((a + b) >> 1)) & 0xff
      else if (filter === 4) value = (x + paethPredictor(a, b, c)) & 0xff
      pixels[dstStart + col] = value
    }
  }

  return { width, height, channels, pixels }
}

/**
 * Compares two PNG images with a zero-decode byte-exact fast path and pure-TypeScript pixel diffing when bytes
 * differ (supports RGB/RGBA/grayscale 8-bit non-interlaced PNGs, as Chrome's CDP screenshot produces).
 */
export async function comparePng(
  actual: Uint8Array,
  expected: Uint8Array,
  options: PngDiffOptions = {},
): Promise<PngDiffResult> {
  if (bytesEqual(actual, expected)) {
    const width = actual.byteLength >= 24 ? readUint32BE(actual, 16) : 0
    const height = actual.byteLength >= 24 ? readUint32BE(actual, 20) : 0
    return {
      match: true,
      kind: PngDiffKind.identical,
      diffPixels: 0,
      totalPixels: width * height,
      diffRatio: 0,
      width,
      height,
    }
  }

  const maxChannelDelta = options.maxChannelDelta ?? 2
  const maxDiffRatio = options.maxDiffRatio ?? 0.001
  const [imgA, imgB] = await Promise.all([decodePng(actual), decodePng(expected)])

  if (imgA.width !== imgB.width || imgA.height !== imgB.height) {
    const totalPixels = Math.max(imgA.width * imgA.height, imgB.width * imgB.height)
    return {
      match: false,
      kind: PngDiffKind.sizeMismatch,
      diffPixels: totalPixels,
      totalPixels,
      diffRatio: 1,
      width: imgA.width,
      height: imgA.height,
    }
  }

  const totalPixels = imgA.width * imgA.height
  let diffPixels = 0
  const channels = Math.min(imgA.channels, imgB.channels)
  for (let pixel = 0; pixel < totalPixels; pixel += 1) {
    const offsetA = pixel * imgA.channels
    const offsetB = pixel * imgB.channels
    let different = false
    for (let channel = 0; channel < channels; channel += 1) {
      if (Math.abs((imgA.pixels[offsetA + channel] ?? 0) - (imgB.pixels[offsetB + channel] ?? 0)) > maxChannelDelta) {
        different = true
        break
      }
    }
    if (different) diffPixels += 1
  }

  const diffRatio = totalPixels === 0 ? 0 : diffPixels / totalPixels
  const match = diffRatio <= maxDiffRatio
  return {
    match,
    kind: match ? PngDiffKind.withinTolerance : PngDiffKind.pixelDiff,
    diffPixels,
    totalPixels,
    diffRatio,
    width: imgA.width,
    height: imgA.height,
  }
}
