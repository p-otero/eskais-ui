export const uploadCode = `import { defineUpload, problemDetailError, UploadTransportKind } from "@eskais/app-sdk"

// The record keeps what the transport resolves with (a URL, a storage path), never the bytes.
export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: 10_000_000, // bytes of what's sent, after transform
  maxFiles: 1,
  transport: {
    kind: UploadTransportKind.signedUrl, // ask your service for a URL, then PUT there with progress
    async sign(file, { signal }) {
      const response = await fetch("/api/uploads", { method: "POST", body: JSON.stringify({ name: file.name }), signal })
      if (!response.ok) throw await problemDetailError(response)
      return response.json() // { url, method: "PUT", headers?, ref }
    },
  },
})

export const orders = defineResource<Order>()({
  …,
  fields: [{ key: "number" }, { key: "invoice", upload: invoicePdf }], // FieldKind.file, drawn by ResourceUpload
})`

export const transportsCode = `// A multipart POST to your endpoint; read takes the reference from its JSON body
const avatar = defineUpload({
  accept: ["image/*"],
  transform: (file) => compressImage(file, { maxWidth: 1600 }), // your codec: nothing is bundled
  transport: { kind: UploadTransportKind.multipart, url: "/api/avatars", read: (body) => body.url },
})

// Your own send: a resumable client, a storage SDK, a queue
const attachments = defineUpload({
  maxFiles: 5,
  retry: { attempts: 3 },
  transport: {
    kind: UploadTransportKind.custom,
    send: (file, { onProgress, signal }) =>
      storage.upload(\`attachments/\${file.name}\`, file, {
        signal,
        onProgress: (sent) => onProgress(sent, file.size),
      }), // resolves with the stored path the record keeps
  },
})`

export const uploadHookCode = `import { useUpload } from "@eskais/app-sdk/react"

function Attachments({ value, onChange }: { value: string[]; onChange(next: string[]): void }) {
  const upload = useUpload(attachments, {
    existing: value.length, // counts toward maxFiles
    onSuccess: (item) => onChange([...value, item.ref!]),
  })
  // upload.items: { id, name, status: JobState, progress, message? }; upload.rejected: why a file was left out
  // upload.add(files), upload.cancel(id), upload.retry(id), upload.remove(id)
}`

export const spreadsheetsCode = `// Import: CSV and .xlsx by default; the .xlsx reader loads on the first workbook
export const customerImport = defineImport(customers, { match: { "E-mail": "email" } })
const read = await customerImport.readFile(file, { sheet: "Clientes" }) // { format, table, sheets, sheet }

// Export: a menu with CSV and Excel, from the table's visible columns and their labels
<ResourcePage resource={orders} importer={orderImport} exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }} />

// Or by hand: numbers, booleans and dates stay typed cells
const blob = await toXlsx(rows, [
  { key: "number", label: t("orders.number") },
  { key: "total", label: t("orders.total"), value: (row) => row.total },
  { key: "placedAt", label: t("orders.placedAt"), value: (row) => new Date(row.placedAt) },
])`

export const rawUploadCode = `import { defineUpload, UploadTransportKind } from "@eskais/app-sdk"

// PUT /api/products/7/image with the raw bytes answers with the updated product.
export const productImage = defineUpload<Product>({
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 2_000_000,
  maxFiles: 1,
  resource: () => products, // the answer is a product: it's written into the products' cache
  describe: (row) => ({ name: row.name, url: row.imageUrl ?? undefined }),
  transport: {
    kind: UploadTransportKind.raw, // the file as the body, its type as Content-Type
    url: (_file, id) => \`/api/products/\${String(id)}/image\`,
    read: (body) => product.parse(body),
  },
})

<ResourceUpload upload={productImage} target={row.id} value={row} onValueChange={removeImage} label="Image" image />`

export const dryRunCode = `import { defineImport, type ServerImport } from "@eskais/app-sdk"

// POST /api/products/import?dryRun=true checks the file; dryRun=false saves every row or none.
const server: ServerImport<Product> = {
  async check(rows, { signal }) {
    const found = await sendImport(rows, true, signal) // { created, updated, errors: [{ row: 3, property: "sku", message }] }
    const issues = found.errors.map((error) => ({ index: error.row - 1, field: error.property, message: error.message }))
    return { created: found.created, updated: found.updated, issues }
  },
  async commit(rows, { signal }) {
    const { created, updated } = await sendImport(rows, false, signal) // a 400 names rows: rows[2].sku
    return { created, updated }
  },
}

export const productImport = defineImport(products, { server })`
