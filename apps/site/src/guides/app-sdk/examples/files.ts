import type { Example } from "../gallery"

export const uploadExamples: readonly Example[] = [
  {
    title: "receipts.ts",
    lead: "Expense receipts: photos or PDFs, up to five per report, sent to a signed URL your API hands out.",
    code: `export const receipts = defineUpload<string>({
  accept: ["image/*", ".pdf"],
  maxSize: 8_000_000,
  maxFiles: 5,
  transport: {
    kind: UploadTransportKind.signedUrl,
    sign: async (file, { signal }) => {
      const response = await fetch("/api/receipts/sign", { method: "POST", body: JSON.stringify({ name: file.name }), signal })
      if (!response.ok) throw await problemDetailError(response)
      return response.json() // { url, ref }
    },
  },
})`,
  },
  {
    title: "product-photos.ts",
    lead: "Product photos shrunk in the browser before they're sent to your multipart endpoint.",
    code: `export const productPhoto = defineUpload<{ url: string; width: number }>({
  accept: ["image/jpeg", "image/png", "image/webp"],
  maxSize: 2_000_000, // after transform
  transform: (file) => resizeImage(file, { maxWidth: 1600 }), // your own canvas code
  transport: {
    kind: UploadTransportKind.multipart,
    url: "/api/products/photos",
    read: (body) => photoSchema.parse(body),
  },
  describe: (ref) => ({ name: ref.url.split("/").at(-1) ?? "", url: ref.url }),
})`,
  },
  {
    title: "contracts.ts",
    lead: "Signed contracts checked before they're sent: a PDF whose name carries the customer's number.",
    code: `export const signedContract = defineUpload<string>({
  accept: [".pdf"],
  maxFiles: 1,
  validate: (file) => /^C-\\d{5}/.test(file.name) || { allowed: false, reason: "Name the file after the customer, like C-00042.pdf." },
  retry: { attempts: 3 },
  transport: { kind: UploadTransportKind.multipart, url: "/api/contracts/files", read: (body) => String(body) },
})`,
  },
  {
    title: "chunked.ts",
    lead: "Large warehouse scans sent in chunks by your own code, with progress and Cancel.",
    code: `export const scans = defineUpload<string>({
  concurrency: 1,
  transport: {
    kind: UploadTransportKind.custom,
    async send(file, { onProgress, signal }) {
      const { id } = await api.startUpload(file.name, { signal })
      for (let offset = 0; offset < file.size; offset += chunkSize) {
        await api.sendChunk(id, file.slice(offset, offset + chunkSize), { signal })
        onProgress(Math.min(file.size, offset + chunkSize), file.size)
      }
      return api.finishUpload(id, { signal })
    },
  },
})`,
  },
]

export const importExamples: readonly Example[] = [
  {
    title: "inventory-import.ts",
    lead: "A stock count from the warehouse's spreadsheet, matched by SKU so a second import updates the rows.",
    code: `export const stockImport = defineImport(items, {
  match: { SKU: "sku", Qty: "onHand", Cantidad: "onHand" },
  mode: ImportMode.upsert,
  key: "sku",
  fields: ["sku", "onHand"], // only these columns are read and written
})`,
  },
  {
    title: "member-import.ts",
    lead: "Team members from a CSV export of another tool, created in batches of 50 through your bulk endpoint.",
    code: `export const memberImport = defineImport(members, {
  formats: [FileFormat.csv],
  chunk: 50,
  run: async (rows, context) => {
    const result = await api.inviteMany(rows, context) // { ok, failed: [{ index, error }] }
    return result
  },
})`,
  },
  {
    title: "price-list.ts",
    lead: "A supplier's price list workbook with one sheet per brand: read the chosen sheet and preview it.",
    code: `const file = await priceImport.readFile(upload, { sheet: "Acme" }) // file.sheets lists them all
const mapping = priceImport.match(file.table.header)
const preview = await priceImport.check(priceImport.recordsOf(file.table, mapping))
preview.invalid // rows the fields reject, each with its issues; errorsCsv() downloads them`,
  },
]

export const exportExamples: readonly Example[] = [
  {
    title: "orders-export.tsx",
    lead: "The orders list offers CSV and Excel, with the table's visible columns in the reader's language.",
    code: `<ResourcePage resource={orders} exporter={{ formats: [FileFormat.csv, FileFormat.xlsx] }} />`,
  },
  {
    title: "monthly-invoices.ts",
    lead: "A month's invoices as a workbook for the accountant, with typed dates and amounts.",
    code: `const book = await exportXlsx(
  invoices,
  { filter: { month: "2026-11" }, sort: [{ field: "number", direction: SortDirection.asc }] },
  {
    sheet: "2026-11",
    columns: [
      { key: "number", label: t("number") },
      { key: "customer.name", label: t("customer") },
      { key: "issuedAt", label: t("issued"), value: (row) => new Date(row.issuedAt) },
      { key: "total", label: t("total"), value: (row) => row.total },
    ],
    context: { signal, session },
  },
  labels.exportTooLarge,
)
if (book instanceof Blob) download(book, "invoices-2026-11.xlsx")`,
  },
  {
    title: "tickets-csv.ts",
    lead: "Tickets to CSV from rows already in memory, with a formatted date column.",
    code: `const csv = toCsv(rows, [
  { key: "subject", label: t("subject") },
  { key: "openedAt", label: t("opened"), format: (row) => fmt.dateTime(row.openedAt) },
])`,
  },
]
