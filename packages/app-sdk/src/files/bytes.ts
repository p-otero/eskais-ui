import { ValueType } from "../core/constants.ts"

export async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof blob.arrayBuffer === ValueType.function) return new Uint8Array(await blob.arrayBuffer())
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener("load", () => {
      const { result } = reader
      resolve(result instanceof ArrayBuffer ? new Uint8Array(result) : new TextEncoder().encode(result ?? ""))
    })
    reader.addEventListener("error", () => reject(reader.error ?? new Error("the file couldn't be read")))
    reader.readAsArrayBuffer(blob)
  })
}

export class FileReadError extends Error {
  override name = "FileReadError"
}

const zipMagic = [0x50, 0x4b, 0x03, 0x04]

export function isZip(bytes: Uint8Array): boolean {
  return zipMagic.every((byte, index) => bytes[index] === byte)
}
