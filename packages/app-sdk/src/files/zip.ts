import { ValueType } from "../core/constants.ts"
import { FileReadError } from "./bytes.ts"

/** A file inside a zip archive: its path and its bytes, uncompressed. */
export type ZipEntry = { name: string; data: Bytes }

/** Bytes over a plain `ArrayBuffer`, what the platform's streams and `Blob` take. */
export type Bytes = Uint8Array<ArrayBuffer>

const ZipMethod = { stored: 0, deflate: 8 } as const

// Spec: APPNOTE.TXT 4.3, the signatures of a local header, a central directory header and its end record.
const localSignature = 0x04034b50
const centralSignature = 0x02014b50
const endSignature = 0x06054b50
const endSize = 22
const commentLimit = 0xffff
const zip64Marker = 0xffffffff
const utf8Flag = 0x0800
const versionNeeded = 20
const dosDate1980 = 0x0021

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

async function piped(bytes: Bytes, transform: CompressionStream | DecompressionStream) {
  const source = new ReadableStream<Bytes>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  const chunks: Bytes[] = []
  const reader = source.pipeThrough(transform).getReader()
  for (;;) {
    // Perf: a stream gives its chunks one after another; there's nothing to read in parallel.
    // oxlint-disable-next-line no-await-in-loop -- each chunk waits for the one before, by design
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
  }
  return joinBytes(chunks)
}

export function joinBytes(chunks: readonly Uint8Array[]): Bytes {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.length
  }
  return joined
}

const canInflate = () => typeof globalThis.DecompressionStream === ValueType.function
const canDeflate = () => typeof globalThis.CompressionStream === ValueType.function

function inflate(bytes: Bytes) {
  if (!canInflate()) throw new FileReadError("this browser can't decompress zip files")
  return piped(bytes, new DecompressionStream("deflate-raw"))
}

function findEnd(view: DataView) {
  const lowest = Math.max(0, view.byteLength - endSize - commentLimit)
  for (let offset = view.byteLength - endSize; offset >= lowest; offset -= 1)
    if (view.getUint32(offset, true) === endSignature) return offset
  throw new FileReadError("it isn't a zip file")
}

/**
 * The files of a zip archive, by path, with their bytes uncompressed: stored or deflated entries, read with the
 * platform's `DecompressionStream`. `wanted` picks which ones to inflate. ZIP64 and encrypted archives are refused.
 */
export async function readZip(input: Bytes, wanted: (name: string) => boolean = () => true) {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
  if (input.byteLength < endSize) throw new FileReadError("it isn't a zip file")
  const end = findEnd(view)
  const count = view.getUint16(end + 10, true)
  const directory = view.getUint32(end + 16, true)
  if (directory === zip64Marker || count === 0xffff) throw new FileReadError("ZIP64 archives aren't supported")
  const names = new TextDecoder()
  const found: { name: string; method: number; size: number; data: number }[] = []
  let offset = directory
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== centralSignature)
      throw new FileReadError("its directory is damaged")
    const flags = view.getUint16(offset + 8, true)
    const method = view.getUint16(offset + 10, true)
    const size = view.getUint32(offset + 20, true)
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const local = view.getUint32(offset + 42, true)
    const name = names.decode(input.subarray(offset + 46, offset + 46 + nameLength))
    offset += 46 + nameLength + extraLength + commentLength
    if (!wanted(name)) continue
    if (flags & 1) throw new FileReadError("encrypted archives aren't supported")
    if (size === zip64Marker || local === zip64Marker) throw new FileReadError("ZIP64 archives aren't supported")
    if (local + 30 > view.byteLength || view.getUint32(local, true) !== localSignature)
      throw new FileReadError("an entry is damaged")
    const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    found.push({ name, method, size, data })
  }
  const entries = await Promise.all(
    found.map(async ({ name, method, size, data }): Promise<[string, Bytes]> => {
      const raw = input.subarray(data, data + size)
      if (method === ZipMethod.stored) return [name, raw]
      if (method === ZipMethod.deflate) return [name, await inflate(raw)]
      throw new FileReadError(`compression method ${String(method)} isn't supported`)
    }),
  )
  return new Map(entries)
}

/**
 * A zip archive of `entries`, deflated with the platform's `CompressionStream` where it has one and stored
 * otherwise; names are UTF-8.
 */
export async function writeZip(entries: readonly ZipEntry[]): Promise<Bytes> {
  const encoder = new TextEncoder()
  const deflate = canDeflate()
  const packed = await Promise.all(
    entries.map(async (entry) => {
      const compressed = deflate ? await piped(entry.data, new CompressionStream("deflate-raw")) : entry.data
      const smaller = compressed.length < entry.data.length
      return {
        name: encoder.encode(entry.name),
        crc: crc32(entry.data),
        size: entry.data.length,
        body: smaller ? compressed : entry.data,
        method: smaller ? ZipMethod.deflate : ZipMethod.stored,
      }
    }),
  )
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const file of packed) {
    const local = new Uint8Array(30 + file.name.length)
    const head = new DataView(local.buffer)
    head.setUint32(0, localSignature, true)
    head.setUint16(4, versionNeeded, true)
    head.setUint16(6, utf8Flag, true)
    head.setUint16(8, file.method, true)
    head.setUint16(12, dosDate1980, true)
    head.setUint32(14, file.crc, true)
    head.setUint32(18, file.body.length, true)
    head.setUint32(22, file.size, true)
    head.setUint16(26, file.name.length, true)
    local.set(file.name, 30)
    const record = new Uint8Array(46 + file.name.length)
    const entry = new DataView(record.buffer)
    entry.setUint32(0, centralSignature, true)
    entry.setUint16(4, versionNeeded, true)
    entry.setUint16(6, versionNeeded, true)
    entry.setUint16(8, utf8Flag, true)
    entry.setUint16(10, file.method, true)
    entry.setUint16(14, dosDate1980, true)
    entry.setUint32(16, file.crc, true)
    entry.setUint32(20, file.body.length, true)
    entry.setUint32(24, file.size, true)
    entry.setUint16(28, file.name.length, true)
    entry.setUint32(42, offset, true)
    record.set(file.name, 46)
    parts.push(local, file.body)
    central.push(record)
    offset += local.length + file.body.length
  }
  const directorySize = central.reduce((sum, record) => sum + record.length, 0)
  const end = new Uint8Array(endSize)
  const tail = new DataView(end.buffer)
  tail.setUint32(0, endSignature, true)
  tail.setUint16(8, packed.length, true)
  tail.setUint16(10, packed.length, true)
  tail.setUint32(12, directorySize, true)
  tail.setUint32(16, offset, true)
  return joinBytes([...parts, ...central, end])
}
