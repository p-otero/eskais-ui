# Files: import, export and upload

Files never pass through a server of App SDK's:

- an import reads the file in the browser and writes through the resource's service;
- an export reads pages from the service and builds the file in the browser;
- an upload sends each file to storage your app signs or serves.

The CSV and `.xlsx` code has no dependency, and the `.xlsx` code loads on first use. Don't add papaparse, SheetJS or an upload library for these.

## Import CSV and Excel: `defineImport`

```ts
// admin/imports.ts
import { defineImport, FileFormat, ImportMode } from "@eskais/app-sdk"

import { customers } from "./resources"

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Country: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
  formats: [FileFormat.csv, FileFormat.xlsx],
})
```

The `ResourcePage importer={customerImport}` prop, or `<ResourceImport importer={customerImport} />` anywhere, draws the four steps:

1. the file and its sheet;
2. columns paired with fields (by key, label and `match`, ignoring case and accents);
3. a preview with every invalid row and its issues, checked against the create schema;
4. a run in batches with progress and Cancel.

`ImportMode.upsert` updates the rows whose `key` matches, and the session's `import` permission (deny by default with `definePermissions`) gates the button.

```tsx
// admin/customer-import-button.tsx
"use client"

import { ResourceImport } from "@/components/ui/resource-import"

import { customerImport } from "./imports"

export function CustomerImportButton({ onImported }: { onImported: (created: number) => void }) {
  return <ResourceImport importer={customerImport} onDone={(summary) => onImported(summary.created)} />
}
```

From code (a script, a test, an agent's tool):

```ts
// admin/import-file.ts
import type { CallContext } from "@eskais/app-sdk"

import { customerImport } from "./imports"

type ErrorColumns = { error: string; line: string }

export async function importCustomers(
  file: File,
  context: CallContext,
  columns: ErrorColumns,
  onProgress: (share: number) => void,
) {
  const read = await customerImport.readFile(file, { sheet: "Customers" })
  const mapping = customerImport.match(read.table.header)
  const preview = await customerImport.check(customerImport.recordsOf(read.table, mapping))
  if (preview.invalid.length > 0)
    return { summary: undefined, errors: customerImport.errorsCsv(preview.invalid, columns.error, columns.line) }
  const summary = await customerImport.run(preview.valid, {
    signal: context.signal,
    onProgress: (done, total) => onProgress(done / total),
  })
  return { summary, errors: undefined }
}
```

A damaged file, or one that isn't what its name says, rejects with a `FileReadError`.

## Export CSV and Excel

`ResourcePage` and `ResourceTable` have an Export button: `exporter` is `true` (CSV, the default), `false`, or `{ formats: [FileFormat.csv, FileFormat.xlsx] }` for a menu. It writes the visible columns with their labels, for the current filter and sort.

From code, `exportCsv` and `exportXlsx` read the resource's pages and give the file's contents:

```ts
// admin/export-paid.ts
import { exportXlsx, isRefusal, msg, resolveText, SortDirection, type Locale } from "@eskais/app-sdk"

import { orders } from "./resources"
import { OrderStatus } from "./schemas"

export async function exportPaidOrders(signal: AbortSignal, locale: Locale) {
  const file = await exportXlsx(
    orders,
    { filter: { status: [OrderStatus.paid] }, sort: [{ field: "placedAt", direction: SortDirection.desc }] },
    {
      columns: [
        { key: "number", label: orders.in(locale).fieldLabel("number") ?? "number" },
        { key: "total", label: orders.in(locale).fieldLabel("total") ?? "total", value: (row) => row.total },
      ],
      context: { signal },
      sheet: "Orders",
    },
    (count, limit) => resolveText(msg("orders.exportTooLarge", { count, limit }), locale),
  )
  if (isRefusal(file)) throw new Error(file.reason)
  return file
}
```

A browser export reads at most the resource's `exportLimit` (10 000 rows by default) and refuses with your message above it. Bigger exports belong on the server: give the service an `export` method, or run a job (`references/async-and-live.md`).

## Uploads: `defineUpload`

A field holds the stored file's reference (a URL or an id), never its bytes. `defineUpload` says what a field accepts and how each file reaches storage.

```ts
// admin/uploads.ts
import { defineUpload, problemDetailError, UploadTransportKind, type SignedTarget } from "@eskais/app-sdk"

export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: 10_000_000,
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
```

| Transport (`UploadTransportKind`) | How                                                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `signedUrl`                       | `sign(file)` returns `{ url, method, headers, ref }`, then the file goes there with progress (S3, GCS, R2) |
| `multipart`                       | a `multipart/form-data` POST to `url`, with the session's token and an idempotency key                     |
| `custom`                          | `send(file, { signal, onProgress })` for Firebase Storage or any SDK                                       |

Each file sends with its own progress, cancel and retry (2 retries with backoff, one idempotency key). Type, size and count are refused with the catalog's `upload.issues.*` words.

Put it on a resource's field and `ResourceForm` draws the drop zone:

```ts
// admin/invoices.ts
import { defineResource, FieldKind, restService } from "@eskais/app-sdk"
import { z } from "zod"

import { invoicePdf } from "./uploads"

const invoice = z.object({ id: z.number(), number: z.string(), file: z.string().optional() })
export type Invoice = z.infer<typeof invoice>

export const invoices = defineResource<Invoice>()({
  key: "invoices",
  schema: invoice,
  service: restService<Invoice, number>("/api/invoices"),
  title: (row) => row.number,
  fields: [{ key: "number" }, { key: "file", as: FieldKind.file, upload: invoicePdf }],
})
```

Outside a resource form, `ResourceUpload` is the same field:

```tsx
// admin/invoice-upload.tsx
"use client"

import { useState } from "react"

import { ResourceUpload } from "@/components/ui/resource-upload"

import { invoicePdf } from "./uploads"
import { useText } from "./use-text"

export function InvoiceUpload() {
  const t = useText()
  const [file, setFile] = useState<string | string[] | undefined>(undefined)
  return <ResourceUpload upload={invoicePdf} value={file} onValueChange={setFile} label={t("invoices.file")} />
}
```

`useUpload(upload, { existing, onDone })` gives a component the queue (`add`, `cancel`, `retry`, `remove`, `items`) for a UI of your own. Hold the idle timeout while files send with `useIdleHold("upload", busy)` (see `references/session-and-app-state.md`).
