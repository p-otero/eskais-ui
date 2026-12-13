import { SheetReadError } from "@/lib/sheet-types"

type Bytes = Uint8Array<ArrayBuffer>

const STORED = 0
const DEFLATE = 8

// Spec: APPNOTE.TXT 4.3, the signatures of a local header, a central directory header and its end record.
const localSignature = 0x04034b50
const centralSignature = 0x02014b50
const endSignature = 0x06054b50
const endSize = 22
const commentLimit = 0xffff
const zip64Marker = 0xffffffff

async function inflate(bytes: Bytes): Promise<Bytes> {
  if (typeof globalThis.DecompressionStream !== "function")
    throw new SheetReadError("this browser can't decompress zip files")
  const source = new ReadableStream<Bytes>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  return new Uint8Array(await new Response(source.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer())
}

function findEnd(view: DataView) {
  const lowest = Math.max(0, view.byteLength - endSize - commentLimit)
  for (let offset = view.byteLength - endSize; offset >= lowest; offset -= 1)
    if (view.getUint32(offset, true) === endSignature) return offset
  throw new SheetReadError("it isn't a zip file")
}

/** The names of a zip's entries, from its central directory, without reading them. */
function zipNames(input: Uint8Array): string[] {
  return directory(input).map((entry) => entry.name)
}

function directory(input: Uint8Array) {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
  if (input.byteLength < endSize) throw new SheetReadError("it isn't a zip file")
  const end = findEnd(view)
  const count = view.getUint16(end + 10, true)
  const start = view.getUint32(end + 16, true)
  if (start === zip64Marker || count === 0xffff) throw new SheetReadError("ZIP64 archives aren't supported")
  const names = new TextDecoder()
  const entries: { name: string; flags: number; method: number; size: number; local: number }[] = []
  let offset = start
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > view.byteLength || view.getUint32(offset, true) !== centralSignature)
      throw new SheetReadError("its directory is damaged")
    const nameLength = view.getUint16(offset + 28, true)
    entries.push({
      flags: view.getUint16(offset + 8, true),
      method: view.getUint16(offset + 10, true),
      size: view.getUint32(offset + 20, true),
      local: view.getUint32(offset + 42, true),
      name: names.decode(input.subarray(offset + 46, offset + 46 + nameLength)),
    })
    offset += 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
  }
  return entries
}

// Spec: stored and deflated entries only; ZIP64 and encrypted archives are refused.
async function readZip(input: Bytes, wanted: (name: string) => boolean): Promise<Map<string, Bytes>> {
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength)
  const found = directory(input)
    .filter((entry) => wanted(entry.name))
    .map(({ name, flags, method, size, local }) => {
      if (flags & 1) throw new SheetReadError("encrypted files aren't supported")
      if (size === zip64Marker || local === zip64Marker) throw new SheetReadError("ZIP64 archives aren't supported")
      if (local + 30 > view.byteLength || view.getUint32(local, true) !== localSignature)
        throw new SheetReadError("an entry is damaged")
      const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      return { name, method, raw: input.subarray(data, data + size) }
    })
  const entries = await Promise.all(
    found.map(async ({ name, method, raw }): Promise<[string, Bytes]> => {
      if (method === STORED) return [name, raw]
      if (method === DEFLATE) return [name, await inflate(raw)]
      throw new SheetReadError(`compression method ${String(method)} isn't supported`)
    }),
  )
  return new Map(entries)
}

export { readZip, zipNames }
export type { Bytes }
