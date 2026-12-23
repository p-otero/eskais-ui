import { defineUpload, UploadTransportKind, type UploadSendContext } from "@eskais/app-sdk/files"
import { msg } from "@eskais/app-sdk"

const tick = 80
const smallestPhoto = 1_024

function sendToStorage(file: File, { onProgress, signal }: UploadSendContext) {
  return new Promise<string>((resolve, reject) => {
    let sent = 0
    const timer = setInterval(() => {
      sent = Math.min(file.size, sent + Math.max(1, Math.ceil(file.size / 25)))
      onProgress(sent, file.size)
      if (sent < file.size) return
      clearInterval(timer)
      resolve(URL.createObjectURL(file))
    }, tick)
    signal.addEventListener(
      "abort",
      () => {
        clearInterval(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/** A product's photo: one image up to 2 MB, refused with the reason when it's a thumbnail too small to print. */
export const productPhoto = defineUpload<string>({
  accept: ["image/*"],
  maxSize: 2_000_000,
  maxFiles: 1,
  validate: (file) =>
    file.size >= smallestPhoto || {
      allowed: false,
      reason: msg("demo.products.photoTooSmall"),
    },
  transport: { kind: UploadTransportKind.custom, send: sendToStorage },
})
