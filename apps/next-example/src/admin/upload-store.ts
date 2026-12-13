declare global {
  var uploads: Map<string, StoredUpload> | undefined
}

export type StoredUpload = { name: string; type: string; token: string; bytes?: ArrayBuffer }

// Spec: files live in memory on `globalThis`, so the route handlers' bundles share them; a real app writes to its
// object storage and keeps only the URL on the record.
export const uploads = (globalThis.uploads ??= new Map<string, StoredUpload>())

export const pdfType = "application/pdf"
