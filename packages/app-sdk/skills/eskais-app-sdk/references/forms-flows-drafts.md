# Forms, flows, drafts, capabilities and consents

## A record's form: `ResourceForm`

Don't build a create or edit form for a resource by hand. `ResourceForm` draws the resource's fields from its schema and `fields`, and comes with:

- the schema's checks, and server field errors on their fields;
- relations as comboboxes, and uploads with progress;
- a draft and a warning before changes are lost;
- the edit-conflict dialog, or an alert with Reload and Save anyway;
- an order's lines, with a total and each line's server errors;
- the record's values without a form for a role that can't edit it.

Shape it in the definition:

```ts
// admin/products.ts
import { defineResource, FieldKind, FormStage, restService } from "@eskais/app-sdk"
import { z } from "zod"

export const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  sku: z.string().regex(/^[A-Z0-9-]+$/),
  description: z.string().max(2_000).optional(),
  price: z.number().min(0),
  discontinued: z.boolean(),
  replacementSku: z.string().optional(),
})
export type Product = z.infer<typeof product>

export const products = defineResource<Product>()({
  key: "products",
  schema: product,
  service: restService<Product, number>("/api/products", { batch: true }),
  title: (row) => row.name,
  fields: [
    { group: "basics", fields: [{ key: "name" }, { key: "sku", readOnly: (row?: Product) => row !== undefined }] },
    {
      group: "sales",
      fields: [
        { key: "price", as: FieldKind.currency },
        { key: "description", as: FieldKind.textarea, colSpan: 2 },
        { key: "discontinued", as: FieldKind.switch, only: FormStage.edit },
        { key: "replacementSku", hidden: (values: Partial<Product>) => values.discontinued !== true },
      ],
    },
  ],
})
```

- `fields` order and group them. A group's legend is `resources.<key>.groups.<group>`.
- A field takes `as`, `readOnly`, `hidden`, `only` (create or edit), `colSpan` and `requires`, plus `upload` for a file (see `references/files.md`). `hidden(values, { row, session })` follows the form's values as they change, and gets the record it edits (`undefined` in a create) and the session: `{ key: "internalNote", hidden: (values, { row, session }) => row?.paid === true && !isManager(session) }`. `readOnly(row, { values, session })` gets the same. A field hidden for the record is left out of the submit's checks and of the read-only view.
- An edit sends only the fields changed from the record as the form read it, with its version, so Save anyway over a newer version keeps what someone else changed in the other fields; Undo sends back only those fields. A service whose update replaces the record (`restService(base, { updateMethod: HttpMethod.put })`, `capabilities.replaces`) gets every field the form shows.
- `belongsTo` relations become comboboxes searched on the server. `create: true` offers to create the missing record.
- Labels and help come from `resources.<key>.fields` and `descriptions` in the catalog.

```tsx
// admin/product-editor.tsx
"use client"

import { DraftPersist, FlushOn, FormLayout, ResourceFormMode } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"

import { ResourceForm } from "@/components/ui/resource-form"

import { products } from "./products"

export function ProductEditor({ id }: { id?: number }) {
  const { router } = useDataLayer()
  const toList = () => router?.navigate(products.paths.list())
  return (
    <ResourceForm
      resource={products}
      mode={ResourceFormMode.page}
      layout={FormLayout.grid}
      draft={{ guard: true, persist: DraftPersist.local, flushOn: [FlushOn.routeChange, FlushOn.sessionEnd] }}
      onSaved={toList}
      onCancel={toList}
      {...(id === undefined ? {} : { id })}
    />
  )
}
```

### Its words: the submit button and the sentence after a save

Put them in the catalog, never in the screen. `resources.<key>.submit.create` and `.edit` word the submit button ("Create project", "Save changes"), and `.success.create` and `.edit` the toast after a save, with `{title}` and the record's plain fields ("Invite sent to {email}"). The resource's `form: { submit, success }` says the same in the definition. Without either, the button says "Save" and the toast "{title} saved". `resource.submitLabel(stage)` and `resource.successText(stage, row)` read them for your own screens.

```json
{
  "resources": {
    "projects": {
      "submit": { "create": "Create project", "edit": "Save changes" },
      "success": { "create": "Project {title} created" },
      "errors": { "slug": { "taken": "{field} is already used by another project." } }
    }
  }
}
```

`errors.<field>.<code>` words a backend code for one field of this resource, with `{field}` and the values the server sends in the error's `params` (see "Field errors with values" in `references/actions-and-errors.md`).

### A save over someone else's: dialog or alert

`concurrency: { version }` makes a stale save fail with an `EditConflict`. `ResourceForm` settles it field by field in `ResourceConflictDialog` by default. When the screen should only say "This product was changed by someone else.", ask for the alert in the resource's definition: `concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true }`.

- **Reload** drops the edit and shows the server's record; **Save anyway** (with `saveAnyway`) sends the edit again over the newer version, and agents need a person's approval for it.
- `ResourceForm`'s `conflict={ConflictMode.alert}` and `saveAnyway` choose it for one form.
- For a single-field write (a status select, a toggle), use `useEditConflict` with `ResourceConflictAlert`; see "Edit conflicts" in `references/actions-and-errors.md`.

### A role that can't edit

An inline edit the session may not make (`can`, or the session's permissions) shows the reason and `ResourceRecord`, the record's values formatted as the columns show them, instead of a disabled form. Nothing to write: the same edit route serves both roles. `refused={RefusedEdit.form}` (from `resource-form`) keeps the form with its fields off. On a page of your own, `<ResourceRecord resource={products} row={product} fields={["name", "price"]} />` shows a record read-only; `ResourceDetail` is the whole record page.

## A form bound to an action: invite, reply, receive, cancel with a reason

A write that isn't a create or an update is a `defineAction` with an `input` schema, and its form is `ActionForm`, never a hand-written `busy / errors / message` handler:

```tsx
// admin/refund-order.tsx
"use client"

import { ActionTargetKind, defineAction, msg, type ActionTarget } from "@eskais/app-sdk"
import { z } from "zod"

import { ActionForm } from "@/components/ui/resource-action-form"

import { callJson } from "./http"
import { orders } from "./resources"
import type { Order } from "./schemas"

const refundInput = z.object({ amount: z.number().positive(), reason: z.string() })
const refunded = z.object({ amount: z.number() })

const orderId = (target: ActionTarget<Order>) => (target.kind === ActionTargetKind.row ? target.row.id : undefined)

export const refundOrder = defineAction<Order, z.infer<typeof refundInput>, z.infer<typeof refunded>>({
  id: "orders.refund",
  resource: orders,
  input: refundInput,
  run: (target, input, { signal }) =>
    callJson(refunded, `/api/orders/${String(orderId(target))}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal,
    }),
  success: (result) => msg("orders.refunded", { amount: result.amount }),
})

export function RefundOrder({ order }: { order: Order }) {
  return (
    <ActionForm action={refundOrder} target={{ kind: ActionTargetKind.row, row: order }} defaults={{ reason: "" }} />
  )
}
```

A 422 `{ errors: [{ field: "amount", code: "exceeds_refundable", params: { max: 40 } }] }` shows under the amount as `resources.orders.errors.amount.exceeds_refundable` words it: "Refund amount can be at most 40 €."

- It draws the input schema's fields (`fields` picks them, `children` brings your own `FormField`s), labelled by `resources.<key>.fields.<field>` for the action's resource.
- The schema checks the values; the server's 422 lands on its fields, worded by code with its values; anything else shows in the form's root error.
- Done, it shows the action's `success` sentence and puts the defaults back.
- `partial={(answer) => …}` keeps it open on an answer that isn't done (a 409 `series_conflict`, a bulk result with failures), with its message and a retry that sends the values again with `retry.input` over them: `{ message: msg("bookings.someTaken"), retry: { label: msg("bookings.bookFree"), input: { skipConflicts: true } } }`.
- A refused action shows the reason and keeps the submit off. Agents `submit(values)` and `retry()` through its group, and a failure tells them each field's error.
- `ActionFormDialog` (`trigger`) is the same in a dialog that closes and toasts once done. `ResourceActionButton` opens it for an action with `input`, so the button needs no form of yours either.

### Fields the schema can't say: options, passwords, a repeat

Declare them on the action, by input path, with a resource field's shape (`label`, `description`, `placeholder`, `as`, `options`, `valueLabels`, `values`, `hidden`, `readOnly`). Every form of the action takes them: `ActionForm`, `ActionFormDialog`, the button, a row's menu.

```tsx
// admin/invite-member.tsx
"use client"

import { defineAction, FieldKind, JsonFormat, matches, type Option } from "@eskais/app-sdk"
import { z } from "zod"

import { ActionForm } from "@/components/ui/resource-action-form"

const inviteInput = z.object({
  email: z.email(),
  role: z.string(),
  password: z.string().min(8).meta({ format: JsonFormat.password }),
})

async function fetchRoles(): Promise<readonly Option[]> {
  const response = await fetch("/api/roles")
  const roles: unknown = await response.json()
  return Array.isArray(roles) ? roles.map((role) => ({ value: String(role), label: String(role) })) : []
}

export const inviteMember = defineAction<unknown, z.infer<typeof inviteInput>>({
  id: "members.invite",
  input: inviteInput,
  fields: {
    role: { as: FieldKind.select, options: fetchRoles },
    passwordAgain: { as: FieldKind.password, transient: true, validate: matches("password") },
  },
  run: async (_target, input, { signal }) => {
    await fetch("/api/members", { method: "POST", body: JSON.stringify(input), signal })
  },
})

export function InviteMember() {
  return <ActionForm action={inviteMember} defaults={{ email: "", role: "", password: "", passwordAgain: "" }} />
}
```

- `format: "password"` in the schema (`JsonFormat.password`) is already a masked field; `as: FieldKind.password` masks one the schema can't mark.
- `options` as a function loads once and is cached with the app's queries.
- `transient: true` is a field only in the form: shown and checked, never sent, and the input schema never sees it. A key the schema lacks goes right after the declared key before it.
- `validate(value, values)` runs on submit and when the field loses focus, and its message lands on the field: a string, or `msg(…)` in the app's language. `matches("password")` says the catalog's `issues.mismatch`; `matches("password", msg("members.repeatPassword"))` words it your way.
- A resource field takes the same `transient` and `validate`: `fields: [{ key: "email" }, { key: "emailAgain", transient: true, validate: matches("email") }]` in `defineResource`, and `ResourceForm` checks it and leaves it out of the save.
- An action field's `hidden` also gets the row the form acts on and the session: `refund: { hidden: (values, { row, session }) => row?.paid !== true }`. The row is `undefined` for a global or bulk action.
- A `select` or `radio` over a number in the schema (`assigneeId: z.number()`) shows its options as text and gives the form back the number, in every form: no `Number(values.x)` of your own. A multiple choice over numbers (`watcherIds: z.array(z.number())` with `as: FieldKind.select` for a multi-select or `FieldKind.checkbox` for checkboxes) gives back numbers the same way.
- A row action opens its form with those fields. To pick fields or bring your own for one table, pass `{ action, fields, form }` in `ResourceTable`'s or `ResourceRowActions`' `actions`, or `fields` and `form` to `ResourceActionButton` (its children stay the button's content).

For your own markup, `useActionForm(action, target, { partial, values })` gives `fields` (the schema's with the action's over them), `submit(values)` (it never rejects: `FormOutcome.done`, `partial` or `failed`), `fieldErrors`, `rootError`, `message`, `partial`, `retry()` and `reset()`.

For a form that isn't about a resource and runs no action (a filter panel, a local calculator), use Eskais UI's `Form` and `FormField` (see the forms reference of the `eskais-ui` skill), with `NativeSelect options placeholder` inside a field rather than a `<select>` of your own, which agents can't set. A password change or a contact message is an action: use `ActionForm`.

## A recurring series: repeat, taken dates, this and following

A booking, a shift or a class that repeats is one create with a `FieldKind.recurrence` field. Never write the frequency select, the 409 dates or the retry by hand:

```tsx
// admin/bookings.ts
import {
  ActionTargetKind,
  defineAction,
  defineResource,
  FieldKind,
  FormStage,
  restService,
  SeriesScope,
  seriesScopeField,
} from "@eskais/app-sdk"
import { z } from "zod"

const booking = z.object({
  id: z.number(),
  date: z.iso.date(),
  seriesId: z.string().optional(),
  repeat: z
    .object({
      frequency: z.enum(["daily", "weekly"]),
      interval: z.number().int().positive().optional(),
      until: z.iso.date().optional(),
      count: z.number().int().positive().optional(),
    })
    .optional(),
})
type Booking = z.infer<typeof booking>

export const bookings = defineResource<Booking>()({
  key: "bookings",
  schema: booking,
  service: restService<Booking, number>("/api/bookings"),
  fields: [
    { key: "date", as: FieldKind.date },
    { key: "repeat", as: FieldKind.recurrence, only: FormStage.create, series: { start: "date" } },
  ],
})

const cancelInput = z.object({ scope: z.enum([SeriesScope.single, SeriesScope.following]).default(SeriesScope.single) })

export const cancelBooking = defineAction<Booking, z.infer<typeof cancelInput>>({
  id: "bookings.cancel",
  resource: bookings,
  input: cancelInput,
  fields: { scope: seriesScopeField<Booking>({ inSeries: (row) => row.seriesId !== undefined }) },
  run: async (target, input, { signal }) => {
    const id = target.kind === ActionTargetKind.row ? target.row.id : undefined
    await fetch(`/api/bookings/${String(id)}/cancel`, { method: "POST", body: JSON.stringify(input), signal })
  },
})
```

- The field is "Doesn't repeat / Every day / Every week", then a last date or a number of dates, and with `series.start` "6 dates, the last on 30 Dec 2026". It sends `repeat: { frequency, interval?, until? | count? }` (a `Recurrence`) with the create, nothing when it doesn't repeat.
- A 409 whose body lists the taken dates (`{ conflicts: ["2026-12-08", { date, reason }] }`, or `conflictingDates`, `dates`) shows them in the form with "Save available dates only", which sends the body again with `skipConflicts: true`. Another flag is `series: { skip: "force" }`; another body, `series: { skip: (body) => ({ ...body, mode: "available" }) }`.
- An answer of `{ items, skipped }` toasts "4 saved; 2 dates skipped"; one record saves as usual.
- `seriesScopeField` asks "This one only / This and the following ones" (`scopes: [SeriesScope.single, SeriesScope.following, SeriesScope.all]` adds "The whole series") for a record of a series, and is left out for one that isn't, so the schema's default applies.
- Outside these blocks: `seriesConflictsOf(error)` reads the dates from `ServiceError.cause`, `seriesCreatedOf(answer)` the envelope, `recurrenceDates(start, rule)` the days, `skipConflicts(body)` the retry's body. An action that books (not a create) uses `ActionForm partial` with `retry.input: { skipConflicts: true }` instead.
- Words are the catalog's `series.*`, in English and Spanish.

## Lines and nested bodies: an order with its lines

A record created with its lines in one body (`{ supplier, lines: [{ productId, quantity, unitCost }] }`) declares that body on its service, and keeps the lines as an embedded list. `ResourceForm` then draws a `ResourceLines` table, and `create` and `update` take the nested body.

```ts
// admin/purchase-orders.ts
import { defineResource, embeds, quantityTimes, restService } from "@eskais/app-sdk"
import { z } from "zod"

import { products } from "./products"

const line = z.object({ productId: z.number(), quantity: z.number().int().min(1), unitCost: z.number().min(0) })

const purchaseOrder = z.object({
  id: z.number(),
  number: z.string(),
  supplier: z.string().min(1),
  lines: z.array(line),
})
export type PurchaseOrder = z.infer<typeof purchaseOrder>

export const purchaseOrderInput = purchaseOrder.pick({ supplier: true, lines: true })
export type PurchaseOrderInput = z.infer<typeof purchaseOrderInput>

export const purchaseOrders = defineResource<PurchaseOrder>()({
  key: "purchase-orders",
  schema: purchaseOrder,
  createSchema: purchaseOrderInput,
  service: restService<PurchaseOrder, number, Record<string, unknown>, PurchaseOrderInput, PurchaseOrderInput>(
    "/api/purchase-orders",
  ),
  title: (row) => row.number,
  relations: { lines: embeds(z.array(line)) },
  fields: [
    { key: "supplier" },
    {
      key: "lines",
      fields: [{ key: "productId", resource: () => products }],
      total: { amount: quantityTimes("unitCost"), currency: "EUR" },
    },
  ],
})
```

- Don't widen the service to `Partial<PurchaseOrder>` or cast the body: `restService` and `springService` take `Create` and `Update` after `F`, and a resource whose service doesn't say keeps partial rows.
- A line field's `resource` makes its id a combobox; `as` sets any other control. The rest of a field's options work on a line too: `options`, `values` and `valueLabels`, `placeholder`, `description`, `hidden` (`{ key: "id", hidden: true }`; the line keeps its value), `readOnly` (asked with the line's values), `requires`, `render`. Fields you don't name stay, in the schema's order.
- A number is saved as it was typed or set by an agent, decimals included. One the schema refuses (2.6 in an `integer`) stays in the field with the schema's error. The arrows move by 1, or by the schema's `multipleOf`; a currency's still move by 1 when that is a fraction (0.01).
- `total` adds a running total, formatted in the `DataLayer`'s language.
- Lines are added, removed and moved up or down from the keyboard. Agents use the lines' group: `add({ productId, quantity })`, `remove(2)`, `moveUp(2)`, `moveDown(2)`, refused with why.
- The server's error on a line, `lines[2].quantity` as Spring writes it or `lines.2.quantity`, shows on that cell; one at `lines` ("Add at least one line.") under the table. `fieldPathOf` reads both forms the same.
- Without a `layout`, lines are a table, and groups on a narrow screen. `layout: LinesLayout.groups` on the field always draws each line as a group named "Line 1" with plain field labels (Product, Quantity), instead of table rows whose cells are named "Product 1". Add line puts the focus in the new line's first field and Remove line gives it back to Add line.
- In a form of your own, render `ResourceLines name label fields layout` inside the registry `Form`; `labels={{ add, remove, line, total }}` changes the words for this form, and `control={(column, line) => …}` puts a control of your own in a cell (a `NativeSelect` whose options read "Wing nut M6 (WN-M6)"), still bound, validated and named by the cell's `FormField`. Don't rebuild the lines with `useFormFieldArray` because a label didn't fit.

```tsx
// admin/new-purchase-order.tsx
"use client"

import { useResourceMutations } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

import { purchaseOrders } from "./purchase-orders"

export function ReorderButton({ productId, label }: { productId: number; label: string }) {
  const { create } = useResourceMutations(purchaseOrders)
  return (
    <Button onClick={() => void create({ supplier: "Greenhill", lines: [{ productId, quantity: 50, unitCost: 0.3 }] })}>
      {label}
    </Button>
  )
}
```

## A wizard: `defineFlow` and `ResourceFlow`

A flow is a form split into steps:

- each step checks only its own fields, then an optional async guard;
- the progress is kept as a draft, so a reload resumes it;
- leaving a begun flow asks first.

```tsx
// admin/new-customer.tsx
"use client"

import { defineConsent, defineFlow, DraftPersist, FlushOn, msg, type ConsentRecord } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"
import { z } from "zod"

import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ResourceFlow } from "@/components/ui/resource-flow"

import { customers } from "./resources"
import { CustomerStatus } from "./schemas"

const newCustomer = z.object({
  name: z.string().min(1).max(120),
  email: z.email(),
  countryId: z.coerce.number().int().positive(),
  taxId: z.string().max(20).optional(),
})

type NewCustomer = z.infer<typeof newCustomer> & { terms?: ConsentRecord | null }

export const termsOfService = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

export const newCustomerFlow = defineFlow<NewCustomer>({
  id: "newCustomer",
  schema: newCustomer,
  initial: { name: "", email: "", taxId: "" },
  persist: DraftPersist.local,
  flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  forget: ["taxId"],
  steps: [
    {
      id: "details",
      fields: ["name", "email"],
      guard: async (values, { signal }) => {
        const found = await customers.service.list(
          { filter: { email: values.email }, sort: [], size: 1, position: { page: 1 } },
          { signal },
        )
        return found.items.length === 0 || { allowed: false, reason: msg("customers.emailTaken") }
      },
    },
    { id: "billing", fields: ["countryId", "taxId"], skip: (values) => values.countryId === undefined },
    { id: "terms", consents: [termsOfService] },
  ],
  run: ({ terms: _terms, ...values }, context) =>
    customers.service.create({ ...values, status: CustomerStatus.active }, context),
})

export function NewCustomerScreen({ userId }: { userId: string }) {
  const t = useText()
  return (
    <ResourceFlow
      flow={newCustomerFlow}
      label={t("flows.newCustomer.title")}
      progressKey={userId}
      completed={<p>{t("flows.newCustomer.done")}</p>}
      steps={{
        details: (
          <>
            <FormField name="name" label={t("resources.customers.fields.name")}>
              <Input autoComplete="organization" />
            </FormField>
            <FormField name="email" label={t("resources.customers.fields.email")}>
              <Input type="email" autoComplete="email" />
            </FormField>
          </>
        ),
        billing: (
          <>
            <FormField name="countryId" label={t("resources.customers.fields.countryId")}>
              <Input inputMode="numeric" />
            </FormField>
            <FormField name="taxId" label={t("resources.customers.fields.taxId")}>
              <Input />
            </FormField>
          </>
        ),
      }}
    />
  )
}
```

- A guard answers `true` (or nothing) to go on, or a refusal whose reason is a `msg()`. One guard runs at a time.
- `skip(values)` leaves a step out while it's true.
- Moves (`next`, `back`, `goTo`, `complete`) resolve to `true` or a refusal; they never throw for a refused move. `complete` checks every step, then runs `run`.
- `forget` lists fields that are never stored (a password, an id number). `progressKey` keeps two people's progress apart on one browser.
- Step labels come from `flows.<flow>.steps.<step>` in the catalog, and descriptions from `flows.<flow>.descriptions.<step>`.
- Agents get `next`, `back`, `goTo` and `complete`, which fail with the reason.
- `useFlow(flow, { key })` gives the same run to a wizard UI of your own. Outside React, `flow.open({ key })` makes the run, `run.attach({ router, ask })` guards leaving from an effect and `run.close()` ends it.

## Unsaved changes: drafts

`ResourceForm` keeps a draft by default. Pass `draft` to choose where it's kept and when it saves:

| Option    | Values                                                                                  |
| --------- | --------------------------------------------------------------------------------------- |
| `persist` | `DraftPersist.memory` (the default), `DraftPersist.local`, or any `PreferencesStore`    |
| `guard`   | `true` asks before closing the tab and before in-app navigation through the router      |
| `flushOn` | `FlushOn.routeChange`, `back`, `pagehide`, `sessionEnd` (saves inside an idle sign-out) |
| `ttl`     | how long a stored draft is offered, in ms (a week by default)                           |

For a form of your own, `useDraft` gives the same controller:

```tsx
// admin/note-editor.tsx
"use client"

import { DraftPersist, DraftStatus, FlushOn } from "@eskais/app-sdk"
import { useDraft, useText } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Textarea } from "@/components/ui/textarea"

export function NoteEditor({ orderId }: { orderId: number }) {
  const t = useText()
  const [text, setText] = useState("")
  const { draft, status } = useDraft<{ text: string }>({
    key: `order-note:${String(orderId)}`,
    persist: DraftPersist.local,
    guard: true,
    flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  })
  return (
    <Textarea
      aria-label={t("orders.note")}
      aria-busy={status === DraftStatus.saving}
      value={text}
      onChange={(event) => {
        setText(event.target.value)
        draft?.change({ text: event.target.value })
      }}
      onBlur={() => void draft?.flush()}
    />
  )
}
```

`useDraft` returns the snapshot (`dirty`, `stored`, `status`, `error`) beside `draft`. `draft.load()` reads a stored draft, `checkRestore()` says whether there is one, `restore()` hands it over once (and throws the tagged refusal when there is none), and `discard()` forgets it. Outside React, `draft.attach({ router, session, ask })` guards and listens for `flushOn` from an effect and returns the detach.

## Gated by state: `defineCapability`

A capability gates a feature by a record's state rather than by role: a customer can't be invoiced without a tax id. An action that lists it turns off with the reason, and an agent's call fails with it.

```tsx
// admin/invoicing.tsx
"use client"

import { defineAction, defineCapability, msg } from "@eskais/app-sdk"
import { useCapability, useLocalized } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

import { Op } from "./permissions"
import { customers } from "./resources"
import type { Customer } from "./schemas"

export const invoiceable = defineCapability<Customer>({
  id: "customers.invoiceable",
  can: (customer) => (customer.taxId ?? "") !== "",
  reason: msg("customers.taxIdMissing"),
  requires: Op.write,
})

export const issueInvoice = defineAction<Customer>({
  id: "customers.issueInvoice",
  resource: customers,
  capabilities: [invoiceable],
  run: async (target, _input, { signal }) => {
    await fetch("/api/invoices", { method: "POST", body: JSON.stringify(target), signal })
  },
})

export function InvoiceButton({ customer, onInvoice }: { customer: Customer; onInvoice: () => void }) {
  const action = useLocalized(issueInvoice)
  const { allowed, reason } = useCapability(invoiceable, customer)
  return (
    <Button disabled={allowed !== true} tooltip={reason} onClick={onInvoice}>
      {action.label}
    </Button>
  )
}
```

`requires` is asked of the session first, and its refusal wins.

## Versioned acceptance: `defineConsent`

A consent is a checkbox whose value is the record your server keeps, `{ document, version, acceptedAt }`. A newer `version` asks again.

```tsx
// admin/sign-up.tsx
"use client"

import { defineConsent, withConsents } from "@eskais/app-sdk"
import { useText } from "@eskais/app-sdk/react"
import { z } from "zod"

import { Form, FormActions, FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ConsentField } from "@/components/ui/resource-consent"

const privacy = defineConsent({ document: "privacy", version: "2026-11", href: "/legal/privacy" })
const signUp = withConsents(z.object({ email: z.email() }), [privacy])

export function SignUpForm({ onSubmit }: { onSubmit: (values: unknown) => Promise<void> }) {
  const t = useText()
  return (
    <Form schema={signUp} onSubmit={onSubmit} label={t("signUp.title")}>
      <FormField name="email" label={t("signUp.email")}>
        <Input type="email" autoComplete="email" />
      </FormField>
      <ConsentField consent={privacy} showVersion />
      <FormActions labels={{ submit: t("signUp.submit") }} />
    </Form>
  )
}
```

`ConsentField` renders the catalog's `consent.accept` sentence with the document's link inside it. A required consent refuses to submit while unchecked. A flow step asks for consents with `consents: [terms]`.
