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

### A server's dry run

When the server validates the whole file itself (`POST /api/products/import?dryRun=true`, then `dryRun=false`, every row or none), give the import a `server`. The preview then adds the server's per-row errors and what it would create and update, and Import commits once.

```ts
// admin/product-import.ts
import { defineImport, httpServiceError, ServiceFailure, type ServerImport } from "@eskais/app-sdk"
import { z } from "zod"

import { products, type Product } from "./products"

const answer = z.object({
  created: z.number(),
  updated: z.number(),
  errors: z.array(z.object({ row: z.number(), property: z.string(), message: z.string() })),
})

async function send(rows: Partial<Product>[], dryRun: boolean, signal: AbortSignal) {
  const response = await fetch(`/api/products/import?dryRun=${String(dryRun)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rows }),
    signal,
  })
  const body: unknown = await response.json()
  if (!response.ok) throw new ServiceFailure(httpServiceError(response.status, body))
  return answer.parse(body)
}

const server: ServerImport<Product> = {
  async check(rows, { signal }) {
    const found = await send(rows, true, signal)
    const issues = found.errors.map((error) => ({
      index: error.row - 1,
      field: error.property,
      message: error.message,
    }))
    return { created: found.created, updated: found.updated, issues }
  },
  async commit(rows, { signal }) {
    const { created, updated } = await send(rows, false, signal)
    return { created, updated }
  },
}

export const productImport = defineImport(products, { server })
```

- `check`'s issues are by the row's index in the rows sent (the valid ones); `dryRun(preview, context)` joins them to the preview's lines.
- A refused commit whose field errors name rows (`rows[2].sku`) fails those lines; a service error builder (`httpServiceError`, or the Spring presets) already reads them as field errors.
- **The server decides creates and updates.** Return `actions: [{ index, action: ImportRowAction.update }]` from `check` and each preview row gets its `action`, a "New" or "Update" column of your own preview. In an upsert whose update rows carry only the fields they change (`WN-M6` with just `reorderPoint`), pass `localCheck: false`: the create schema then doesn't drop them in the browser, and the server's dry run words every problem.
- A number column keeps a cell that isn't a number as its text (`"n/a"`), so the server says what's wrong with it.
- A page instead of the dialog: `readFile`, `match`, `recordsOf`, `check`, `dryRun` and `run` are the steps `ResourceImport` takes; call them from your own screen with the same import.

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
| `multipart`                       | a `multipart/form-data` POST to `url`, under `field`; `read` reads the answer                              |
| `raw`                             | the raw file as the body with its type, to `url(file, target)`; `read` reads the answer                    |
| `custom`                          | `send(file, { signal, session, idempotencyKey, onProgress, target, backend })` for Firebase or any SDK     |

Each file sends with its own progress, cancel and retry (2 retries with backoff, one idempotency key). Type, size and count are refused with the catalog's `upload.issues.*` words.

The session goes only to the app's own origin. `multipart` and `raw` add the session's bearer token, the idempotency key and the backend client's headers for a relative URL or one on the page's or the backend's origin (`UploadAuth.session`); any other origin (Cloudinary, UploadThing) gets only the transport's own `headers` (`UploadAuth.none`). Set `auth` on the transport only to change that: `UploadAuth.session` for your own API on another origin, `UploadAuth.none` for a third party behind your domain. `signedUrl` never sends the session.

Give the upload the app's backend client (`backend: createBackendClient({ baseUrl, headers, credentials })`) when the API isn't on the page's origin or needs a CSRF header: a relative URL goes to its `baseUrl`, with its headers and, with `credentials: "include"`, its cookies. A `custom` transport that sends with progress calls `uploadRequest({ method, url, body, headers, accept }, context)`, which applies the same rules and resolves with `{ status, headers, body }` (an S3 part's `ETag`; `accept: [308]` for a GCS resumable chunk).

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

import { useText } from "@eskais/app-sdk/react"
import { useState } from "react"

import { ResourceUpload } from "@/components/ui/resource-upload"

import { invoicePdf } from "./uploads"

export function InvoiceUpload() {
  const t = useText()
  const [file, setFile] = useState<string | string[] | undefined>(undefined)
  return <ResourceUpload upload={invoicePdf} value={file} onValueChange={setFile} label={t("invoices.file")} />
}
```

In an edit form, `ResourceForm` gives each upload the record's id as its `target`. While files are still sending, it holds Save with the reason beside it, and an agent's `submit` fails with that reason.

A file field without `upload` holds the `File` itself, and `restService` refuses to put it in a JSON body (a validation error on the field). For a backend that takes the record and its files in one request (Spring's `@RequestPart` DTO plus a `MultipartFile`), give the service `body: BodyEncoding.multipart`: the record goes as a JSON part (`data`, or `dataPart`) and each file under its field's key.

`useUpload(upload, { existing, onSuccess })` gives a component the queue (`add`, `cancel`, `retry`, `remove`, `items`) for a UI of your own; without React, `upload.open(options)` is the queue and `close()` ends it. Hold the idle timeout while files send with `useIdleHold("upload", { enabled: busy })` (see `references/session-and-app-state.md`).

### An image `PUT` that answers with the record

When the server takes the raw bytes on the record's own URL (`PUT /api/products/7/image`, `Content-Type: image/png`) and answers with the updated record, use the `raw` transport and name the `resource`: the record is the reference, and it's written into that resource's cache, so every list and page shows the new image.

```ts
// admin/product-image.ts
import { defineUpload, UploadTransportKind } from "@eskais/app-sdk"

import { product, products, type Product } from "./products"

export const productImage = defineUpload<Product>({
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 2_000_000,
  maxFiles: 1,
  resource: () => products,
  describe: (row) => ({ name: row.sku, url: `/api/products/${String(row.id)}/image` }),
  transport: {
    kind: UploadTransportKind.raw,
    url: (_file, id) => `/api/products/${String(id)}/image`,
    read: (body) => product.parse(body),
  },
})
```

```tsx
// admin/product-image-field.tsx
"use client"

import { ResourceUpload } from "@/components/ui/resource-upload"

import { productImage } from "./product-image"
import type { Product } from "./products"

export function ProductImageField({ row, label }: { row: Product; label: string }) {
  return (
    <ResourceUpload
      upload={productImage}
      target={row.id}
      value={row}
      onValueChange={() => undefined}
      label={label}
      image
    />
  )
}
```

`target` is what `url(file, target)` gets: the record's id. Don't hand-roll a `fetch` with the bytes and a cache update.

When the contract words its own refusals and labels, keep the upload and say them:

- `issues: { [UploadIssueCode.type]: msg("products.imageType"), [UploadIssueCode.size]: msg("products.imageSize") }` on `defineUpload` replaces the catalog's sentence for that upload; a message gets `{ file, max }` ("Image must be {max} or smaller.").
- `ResourceUpload labels={{ browse, drop, remove }}` names the picker and the remove button ("Remove image"), and `alt={() => product.name}` gives a stored image the record's name as its text alternative.
- A field of your own (a plain labelled file input) keeps the transport, the checks and the cache write through `useUpload(productImage, { target: row.id })`.
