import { defineUpload, UploadTransportKind, type SignedTarget } from "@eskais/app-sdk/files"
import { problemDetailError } from "@eskais/app-sdk"

export const invoiceMaxSize = 10_000_000

export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: invoiceMaxSize,
  maxFiles: 1,
  transport: {
    kind: UploadTransportKind.signedUrl,
    async sign(file, { signal }) {
      const response = await fetch("/api/uploads", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
        signal,
      })
      if (!response.ok) throw await problemDetailError(response)
      const target: SignedTarget<string> = await response.json()
      return target
    },
  },
})
