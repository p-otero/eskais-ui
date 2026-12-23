# Files: import, export and upload

Files never pass through a server of App SDK's:

- an import reads the file in the browser and writes through the resource's service;
- an export reads pages from the service and builds the file in the browser;
- an upload sends each file to storage your app signs or serves.

The CSV and `.xlsx` code has no dependency, and the `.xlsx` code loads on first use. Don't add papaparse, SheetJS or an upload library for these.

## Import CSV and Excel: `defineImport`

```ts
// admin/imports.ts
import { defineImport, FileFormat, ImportMode } from "@eskais/app-sdk/files"

import { customers } from "./resources"

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Country: "country" },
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

A value in a column that the resource's `hidden` leaves out of its row isn't saved, and the import says so: the preview marks the cell and counts them, and the summary's `leftOut` lists them by field, `[{ field: "reason", count: 2, lines: [3, 5] }]`, of the rows it saved. It's empty when every value was. Each preview row has its own `leftOut`, and an agent reads the same sentence in the import tool's `value` once it ends.

`ImportMode.upsert` updates the rows whose `key` matches, and the resource's `can` for `import` (one of the `create` verbs) gates the button.

```tsx
// admin/customer-import-button.tsx
"use client"

import { ResourceImport } from "@/components/ui/resource-import"

import { customerImport } from "./imports"

export function CustomerImportButton({ onImported }: { onImported: (created: number) => void }) {
  return <ResourceImport importer={customerImport} onSuccess={(summary) => onImported(summary.created)} />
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
import { defineImport, type ServerImport } from "@eskais/app-sdk/files"
import { httpServiceError, ServiceFailure } from "@eskais/app-sdk"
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

## Export CSV, Excel and JSON

`exporter` gives `ResourcePage` and `ResourceTable` an Export button: `true` for CSV, or `{ formats: [FileFormat.csv, FileFormat.xlsx] }` for a menu. Without it there is none, and its code never loads. It writes the visible columns with their labels, for the current filter and sort.

From code, `exportCsv` and `exportXlsx` read the resource's pages and give the file's contents:

```ts
// admin/export-paid.ts
import { exportXlsx } from "@eskais/app-sdk/files"
import { defineWords, resolveText, SortDirection, type Locale } from "@eskais/app-sdk"

import { orders, orderStatus } from "./resources"

const words = defineWords("export-paid", { tooLarge: "{count} orders match; the most is {limit}." })

export async function exportPaidOrders(signal: AbortSignal, locale: Locale) {
  const file = await exportXlsx(
    orders,
    { filter: { status: [orderStatus.values.paid] }, sort: [{ field: "placedAt", direction: SortDirection.desc }] },
    {
      columns: [
        { key: "number", label: orders.in(locale).fieldLabel("number") ?? "number" },
        { key: "total", label: orders.in(locale).fieldLabel("total") ?? "total", value: (row) => row.total },
      ],
      context: { signal },
      sheet: "Orders",
    },
    (count, limit) => resolveText(words.tooLarge({ count, limit }), locale),
  )
  if (!(file instanceof Blob)) throw new Error(file.reason)
  return file
}
```

A browser export reads at most the resource's `exportLimit` (10 000 rows by default) and refuses with your message above it. Bigger exports belong on the server: give the service an `export` method, or run a job (`references/async-and-live.md`).

### `defineExport`: one definition for the button, agents and the backend

When an export needs its own columns, a name, a limit, JSON, or a job past some size, declare it once and pass it to the table:

```ts
// admin/exports.ts
import { defineExport, ExportFormat, type ExportJobInput } from "@eskais/app-sdk/files"
import { Hidden } from "@eskais/app-sdk"
import { defineJob, JobState } from "@eskais/app-sdk/live"
import { z } from "zod"

import { callJson } from "./http"
import { Permission } from "./permissions"
import { orders } from "./resources"

const exportStatus = z.union([
  z.object({ state: z.enum([JobState.queued, JobState.running]) }),
  z.object({ state: z.literal(JobState.done), result: z.object({ rows: z.number() }), download: z.string() }),
  z.object({ state: z.literal(JobState.failed), message: z.string().optional() }),
])

const exportJob = defineJob<ExportJobInput<Record<string, unknown>>, { rows: number }>({
  id: "orders.export",
  start: (input, { signal }) =>
    callJson(z.object({ id: z.string() }), "/api/jobs/export", {
      method: "POST",
      body: JSON.stringify(input),
      headers: { "content-type": "application/json" },
      signal,
    }),
  status: (id, { signal }) => callJson(exportStatus, `/api/jobs/export/${id}`, { signal }),
})

export const ordersExport = defineExport(orders, {
  formats: [ExportFormat.csv, ExportFormat.xlsx, ExportFormat.json],
  columns: [
    { key: "number" },
    { key: "total", value: (row) => row.total },
    { key: "status", can: ({ has }) => has(Permission.ordersAudit) || Hidden },
  ],
  limit: 50_000,
  background: { job: exportJob, over: 5_000 },
})
```

```tsx
// admin/orders-list.tsx
"use client"

import { ResourceTable } from "@/components/ui/resource-table"

import { ordersExport } from "./exports"
import { orders } from "./resources"

export function OrdersList() {
  return <ResourceTable resource={orders} exporter={ordersExport} />
}
```

- It exports the view the list shows: filter, search, sort and scope. Headers are the fields' labels in the person's language; a column whose `can` answers `false` for the person is left out.
- It refuses with why before reading anything: `can` refuses `export`, the format isn't offered, or the count is over `limit`. Over `background.over` rows (2 000 by default) it starts the job instead, and `NavJobs` shows its progress and Download.
- `defineExport({ server: true })` makes the button download from the backend instead of building the file in the browser: `restService` builds `GET /api/orders?export=csv&columns=number,total` with the list's filter, search and sort, and the OpenAPI contract (`app-sdk openapi`) tells the backend team to answer it with the file, under the same session, tenant scope and permissions as the list.
- Agents call `export({ format, filter, search, sort, columns })` on the records group; it returns `{ url, filename, mediaType, rows, content }` (`content` for CSV and JSON) or `{ job }`.

## Uploads: `defineUpload`

A field holds the stored file's reference (a URL or an id), never its bytes. `defineUpload` says what a field accepts and how each file reaches storage.

```ts
// admin/uploads.ts
import { defineUpload, signedUrlTransport, type SignedTarget } from "@eskais/app-sdk/files"
import { problemDetailError } from "@eskais/app-sdk"

export const invoicePdf = defineUpload<string>({
  accept: [".pdf", "application/pdf"],
  maxSize: 10_000_000,
  maxFiles: 1,
  transport: signedUrlTransport({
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
  }),
})
```

Pick the transport by where the file goes. Each factory returns `{ kind, send, remove? }`, the one contract every transport keeps; a literal `{ kind: UploadTransportKind.raw, … }` works too.

| Where the file goes                                                | Transport                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------- |
| Signed URLs available: S3, R2, GCS, Azure SAS, Supabase            | `signedUrlTransport({ sign, complete? })`                  |
| S3 or R2 with a presigned POST policy (form fields)                | `signedPostTransport({ sign })`                            |
| Only your backend, as `multipart/form-data` (Spring, Next)         | `multipartTransport({ url, fields, read })`                |
| Only your backend, the bytes as the body                           | `rawTransport({ url, headers, read })`                     |
| Over about 100 MB: S3 or R2 multipart, GCS resumable, Azure blocks | `chunkedTransport({ protocol, start, … })`                 |
| A tus server (tusd, Supabase resumable)                            | `tusTransport({ endpoint })`                               |
| A legacy API that takes the file inside the record's JSON          | `inlineTransport({ encoding })`                            |
| A provider SDK (Firebase, UploadThing)                             | `customTransport({ send })` with `signal` and `onProgress` |

- A `custom` transport's `send(file, context)` gets `signal`, `session`, `idempotencyKey`, `onProgress`, `target`, `backend`, `request` (`uploadRequest` with progress, the backend client and the session rules) and `resume` (a state kept across tries).
- Azure's Put Blob needs `x-ms-blob-type: BlockBlob`: added for a `*.blob.core.windows.net` URL; a custom domain returns it in the signed `headers`.
- `chunked` and `tus` resend only what the store doesn't hold on a retry; `resume: localResumeStore()` on the upload keeps that past a reload when the person picks the same file again.
- Never point `multipart` at a third party (Cloudinary, UploadThing's ingest) on your own domain without `auth: UploadAuth.none`.
- A file field needs `upload` or a service with `body: BodyEncoding.multipart`.
- Big files never go through a Vercel function (4.5 MB) or a Next server action (1 MB): sign and let the browser send them. Spring allows 1 MB per file and 10 MB per request by default.
- CORS: the bucket allows `PUT` (or `POST` for a policy) from the app's origin; S3 multipart exposes `ETag`, GCS exposes `Range`.

Each file sends with its own progress, cancel and retry (2 retries with backoff, one idempotency key). Type, size and count are refused with the catalog's `upload.issues.*` words.

The session goes only to the app's own origin. `multipart` and `raw` add the session's bearer token, the idempotency key and the backend client's headers for a relative URL or one on the page's or the backend's origin (`UploadAuth.session`); any other origin (Cloudinary, UploadThing) gets only the transport's own `headers` (`UploadAuth.none`). Set `auth` on the transport only to change that: `UploadAuth.session` for your own API on another origin, `UploadAuth.none` for a third party behind your domain. `signedUrl`, `signedPost` and `chunked` never send the session.

Give the upload the app's backend client (`backend: createBackendClient({ baseUrl, headers, credentials })`) when the API isn't on the page's origin or needs a CSRF header: a relative URL goes to its `baseUrl`, with its headers and, with `credentials: "include"`, its cookies. A `custom` transport that sends with progress calls `uploadRequest({ method, url, body, headers, accept }, context)`, which applies the same rules and resolves with `{ status, headers, body }` (an S3 part's `ETag`; `accept: [308]` for a GCS resumable chunk).

`backend` is how an upload shares the app's transport. There's no `fetch` option: an upload sends with `XMLHttpRequest`, the only browser API that reports upload progress, so a custom `fetch` (one that adds a bearer token or refreshes it) would never run. Put what that `fetch` adds in the backend client's `headers()`, which runs before every request, a retry included:

```ts
// admin/avatar-upload.ts
import { createBackendClient } from "@eskais/app-sdk/auth"
import { defineUpload, multipartTransport } from "@eskais/app-sdk/files"

declare function currentAccessToken(): Promise<string>

const api = createBackendClient({
  baseUrl: "https://api.example.com",
  headers: async (): Promise<Record<string, string>> => ({ authorization: `Bearer ${await currentAccessToken()}` }),
})

export const avatar = defineUpload<string>({
  accept: ["image/*"],
  maxFiles: 1,
  backend: api,
  transport: multipartTransport({ url: "/me/avatar", read: (body) => String(body) }),
})
```

A failed upload goes through the same `errors` as every other call (`useUpload` takes the `DataLayer`'s; `upload.open({ errors })` without React): a `401`, or a `419` (an expired session), waits for the one shared re-authentication (`useReauthenticate`, `defineErrors({ reauthenticate })`, `backendSession`'s expiry) and sends again with the new headers; the app's `codes` classify it, and `errors.text` words it, the server's message included where `messageSource` says so. The upload's `retry` still decides how many times a failure is tried again.

Put it on a `file` or an `image` field and the form draws the drop zone:

```ts
// admin/receipts.ts
import { defineResource, restService } from "@eskais/app-sdk"

import { file, number, text } from "@/components/ui/fields"

import { invoicePdf } from "./uploads"

export const receipts = defineResource("receipts", {
  one: "Receipt",
  other: "Receipts",
  service: restService("/api/receipts"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", required: true }),
    file: file({ label: "PDF", upload: invoicePdf, nullable: true }),
  },
})
```

Outside a resource form, `ResourceUpload` is the same field:

```tsx
// admin/invoice-upload.tsx
"use client"

import { useText } from "@eskais/app-sdk/react"

import { ResourceUpload } from "@/components/ui/resource-upload"

import { invoicePdf } from "./uploads"

export function InvoiceUpload() {
  const t = useText()
  return <ResourceUpload upload={invoicePdf} name="invoice" label={t("invoices.file")} />
}
```

On its own it holds the stored reference: `defaultValue` starts it, `name` sends it with the `<form>` around it (one value per file), and `onValueChange` reports each change. Pass `value` and `onValueChange` together to hold it yourself.

In an edit form, `ResourceForm` gives each upload the record's id as its `target`. While files are still sending, it holds Save with the reason beside it, and an agent's `submit` fails with that reason.

Files a form sent and never saved stay in storage unless something deletes them. Sign uploads under a temporary prefix that the store expires and have the server move the file when the record saves; on top of that, give the transport `remove(ref, { request })`: `ResourceForm` calls it for a file it sent that the person took out or replaced, and, with `draft={false}`, for what's left when the form closes without saving. A file stored before the form opened is never deleted.

A file field without `upload` holds the `File` itself, and `restService` refuses to put it in a JSON body (a validation error on the field). For a backend that takes the record and its files in one request (Spring's `@RequestPart` DTO plus a `MultipartFile`), give the service `body: BodyEncoding.multipart`: the record goes as a JSON part (`data`, or `dataPart`) and each file under its field's key.

`useUpload(upload, { existing, onSuccess })` gives a component the queue (`add`, `cancel`, `retry`, `remove`, `items`, `isPending`) for a UI of your own; without React, `upload.open(options)` is the queue and `close()` ends it. Hold the idle timeout while files send with `useIdleHold("upload", { enabled: isPending })` (see `references/session-and-app-state.md`).

### An image `PUT` that answers with the record

When the server takes the raw bytes on the record's own URL (`PUT /api/products/7/image`, `Content-Type: image/png`) and answers with the updated record, use the `raw` transport and name the `resource`: the record is the reference, and it's written into that resource's cache, so every list and page shows the new image.

```ts
// admin/product-image.ts
import { defineUpload, UploadTransportKind } from "@eskais/app-sdk/files"

import { products, type Product } from "./products"
import { rowOf } from "./row-of"

export const productImage = defineUpload<Product>({
  accept: ["image/png", "image/jpeg", "image/webp"],
  maxSize: 2_000_000,
  maxFiles: 1,
  resource: () => products,
  describe: (row) => ({ name: row.sku, url: `/api/products/${String(row.id)}/image` }),
  transport: {
    kind: UploadTransportKind.raw,
    url: (_file, id) => `/api/products/${String(id)}/image`,
    read: (body) => {
      const row = rowOf(products, body)
      if (row === undefined) throw new Error("The image's answer isn't a product.")
      return row
    },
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

- `issues: { [UploadIssueCode.type]: words.imageType, [UploadIssueCode.size]: words.imageSize }` on `defineUpload` replaces the catalog's sentence for that upload; a message gets `{ file, max }` ("Image must be {max} or smaller.").
- `labels: { [UploadLabel.browse]: "Choose an image", [UploadLabel.remove]: "Remove the image" }` on `defineUpload` words that upload's field everywhere, in forms too: `drop`, `browse`, `remove`, `retry` and `cancel`, a message getting `{ name }`, the file's. The catalog's `resources.<key>.dropFile`, `browseFiles` and `upload.*` word every upload field of that resource's forms.
- `alt: () => "The product's photo"` on `defineUpload` is a stored image's text alternative. In a resource form, `image({ altField: "imageAlt" })` reads it from another field of the record as it's typed, so the person writes the image's description beside it.
- `ResourceUpload labels={{ browse, drop, remove, retry, cancel }}` and `alt="Wing nut M6"` (or `alt={(file) => …}`) do the same for one field outside a form.
- A field of your own (a plain labelled file input) keeps the transport, the checks and the cache write through `useUpload(productImage, { target: row.id })`.
