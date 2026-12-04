import { defineUpload, problemDetailError, UploadTransportKind, type SignedTarget } from "@eskais/app-sdk"

/** The largest invoice the backoffice stores: 10 MB. */
export const invoiceMaxSize = 10_000_000

/**
 * An order's invoice, as a PDF. The route handler in `app/api/uploads` signs a one-time URL and the browser PUTs the
 * file there with progress; the order keeps the file's URL. A real app signs an S3, GCS or R2 URL the same way.
 */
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
