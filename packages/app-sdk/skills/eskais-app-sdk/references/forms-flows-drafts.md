# Forms, flows, drafts, gates and consents

## A record's form: `ResourceForm`

Don't build a create or edit form for a resource by hand. `ResourceForm` draws the resource's `fields` with their own controls, and comes with:

- each field's checks and the resource's `check`, and server field errors on their fields;
- relations as comboboxes, and uploads with progress;
- a draft and a warning before changes are lost;
- the edit-conflict dialog, or an alert with Reload and Save anyway;
- an order's lines, with a total and each line's server errors;
- the record's values without a form for a person who can't edit it.

Shape it in the definition:

```ts
// admin/products.ts
import { defineResource, restService, Stage, TextFormat, type Row } from "@eskais/app-sdk"
import { z } from "zod/mini"

import { flag, money, number, text } from "@/components/ui/fields"

export const products = defineResource("products", {
  one: "Product",
  other: "Products",
  service: restService("/api/products", { batch: true }),
  title: (row) => row.name,
  fields: {
    id: number(),
    name: text({ label: "Name", required: true, sortable: true }),
    sku: text({
      label: "SKU",
      required: true,
      only: Stage.create,
      schema: z.string().check(z.regex(/^[A-Z0-9-]+$/, "Capital letters, digits and dashes.")),
    }),
    price: money({ label: "Price", required: true, min: 0 }),
    description: text({ label: "Description", format: TextFormat.multiline, maxLength: 2_000, form: { colSpan: 2 } }),
    discontinued: flag({ label: "Discontinued" }),
    replacementSku: text({ label: "Replaced by", nullable: true }),
  },
  groups: [
    { id: "basics", label: "Basics", fields: ["name", "sku"] },
    { id: "sales", label: "Sales", fields: ["price", "description", "discontinued", "replacementSku"] },
  ],
  hidden: { replacementSku: (values) => values.discontinued !== true },
  submit: { create: "Add product" },
  messages: { created: (row) => `${row.name} added.` },
})
export type Product = Row<typeof products>
```

- `fields.md` has every option of a field, and `check`, `hidden`, `locked` and `groups`. `hidden` and `locked` follow the form's values as they change, and get the record it edits (`undefined` in a create), the session, and its `has` and `user`: `hidden: { internalNote: (values, { row, has }) => … }`. A field hidden for the record is left out of the checks and of the read-only view.
- A field's `can: ({ has }) => has(Permission.ordersMargin) || Hidden` leaves it out for a person without the permission. To show it without editing, use `locked`: `locked: { margin: (values, { has }) => !has(Permission.ordersMargin) }`.
- A relation is searched on the server by name. `create: true` on it offers to create the missing record.
- An edit sends only the fields changed from the record as the form read it, with its version, so Save anyway over a newer version keeps what someone else changed in the other fields; Undo sends back only those fields. A service whose update replaces the record (`restService(base, { updateMethod: HttpMethod.put })`, `capabilities.replaces`) gets every field the form shows.

```tsx
// admin/product-editor.tsx
"use client"

import { DraftPersist, FlushOn } from "@eskais/app-sdk/features"
import { FormLayout, ResourceFormMode } from "@eskais/app-sdk"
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

The resource says them: `submit: { create, update }` for the button and `messages: { created, saved, removed }` for the toast, each a function of the record. Without them the button says "Create product" and "Save changes", in the app's language, and the toast "{title} saved". `resource.submitLabel(stage)` and `resource.successText(stage, row)` read them for your own screens.

A backend's code for one field of this resource is worded in the catalog, `resources.<key>.errors.<field>.<code>`, with `{field}` and the values the server sends in the error's `params` (see "Field errors with values" in `actions-and-errors.md`):

```json
{ "resources": { "projects": { "errors": { "slug": { "taken": "{field} is already used by another project." } } } } }
```

### A save over someone else's: dialog or alert

`concurrency: { version }` makes a stale save fail with an `EditConflict`. `ResourceForm` settles it field by field in `ResourceConflictDialog` by default. When the screen should only say "This product was changed by someone else.", ask for the alert in the resource's definition: `concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true }`.

- **Reload** drops the edit and shows the server's record; **Save anyway** (with `saveAnyway`) sends the edit again over the newer version, and an agent's press needs its person's yes.
- `ResourceForm`'s `conflict={ConflictMode.alert}` and `saveAnyway` choose it for one form.
- For a single-field write (a status select, a toggle), use `useEditConflict` with `ResourceConflictAlert`; see "Edit conflicts" in `references/actions-and-errors.md`.

### A person who can't edit

An inline edit the person may not make (the resource's `can` for `update`) shows the reason and `ResourceRecord`, the record's values formatted as the columns show them, instead of a disabled form. Nothing to write: the same edit route serves both. `refused={RefusedEdit.form}` (from `resource-form`) keeps the form with its fields off. On a page of your own, `<ResourceRecord resource={products} row={product} fields={["name", "price"]} />` shows a record read-only; `ResourceDetail` is the whole record page.

## A form bound to an action: invite, reply, receive, cancel with a reason

A write that isn't a create or an update is a `defineAction` with an `input`, and its form is `ActionForm`, never a hand-written `busy / errors / message` handler:

```tsx
// admin/refund-form.tsx
"use client"

import { ActionForm } from "@/components/ui/resource-action-form"

import { refundOrder, refundReason } from "./refund-order"
import type { Order } from "./resources"

export function RefundForm({ order }: { order: Order }) {
  return <ActionForm action={refundOrder} on={order} defaults={{ reason: refundReason.values.other }} />
}
```

`refundOrder` is in `actions-and-errors.md`.

A 422 `{ errors: [{ field: "amount", code: "exceeds_refundable", params: { max: 40 } }] }` shows under the amount, as the catalog's `resources.orders.errors.amount.exceeds_refundable` words it: "Refund amount can be at most 40 €."

- It draws the input's fields (`fields` picks them, `children` brings your own `FormField`s).
- The fields and the action's `check` judge the values; the server's 422 lands on its fields, worded by code with its values; anything else shows in the form's root error.
- Done, it shows the action's `success` sentence and puts the defaults back.
- Refused by `can`, its button is off and says why; where `can` answers `Hidden`, it shows the fields read-only, with no button, and offers agents nothing: a settings page for someone who may only read them.
- `partial={(answer) => …}` keeps it open on an answer that isn't done (a 409 `series_conflict`, a bulk result with failures), with its message and a retry that sends the values again with `retry.input` over them: `{ message: "Some dates are taken.", retry: { label: "Book the free ones", input: { skipConflicts: true } } }`.
- A refused action shows the reason and keeps the submit off. Agents `submit(values)` and `retry()` through its group, and a failure tells them each field's error.
- `ActionFormDialog` (`trigger`) is the same in a dialog that closes and toasts once done. `ResourceActionButton` opens it for an action with `input`, so the button needs no form of yours either.

### Options from the server, passwords, a repeat

```tsx
// admin/invite-member.tsx
"use client"

import { defineAction, TextFormat, type Option } from "@eskais/app-sdk"

import { choice, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"

async function fetchRoles(): Promise<readonly Option[]> {
  const response = await fetch("/api/roles")
  const roles: unknown = await response.json()
  return Array.isArray(roles) ? roles.map((role) => ({ value: String(role), label: String(role) })) : []
}

export const inviteMember = defineAction({
  id: "members.invite",
  label: "Invite",
  input: {
    email: text({ label: "Email", format: TextFormat.email, required: true }),
    role: choice(fetchRoles, { label: "Role", required: true }),
    password: text({ label: "Password", format: TextFormat.password, required: true, minLength: 8 }),
    passwordAgain: text({ label: "Repeat it", format: TextFormat.password, matches: "password" }),
  },
  run: async (input, { signal }) => {
    await fetch("/api/members", { method: "POST", body: JSON.stringify(input), signal })
  },
})

export function InviteMember() {
  return <ActionForm action={inviteMember} />
}
```

- `choice` takes a `defineValues`, a list of options, or a function that loads them once and keeps them in the app's cache.
- `matches: "password"` is a value typed twice: it must equal that field, and it's never sent. It says the catalog's `issues.mismatch`, or yours: `matches: { field: "password", message: "The passwords differ." }`.
- A `text` is checked and sent without the spaces and line breaks at its ends, in a form, a cell, an action, an import, settings and what an agent gives: a name of only spaces fails `required`, and `minLength`, `validate` and `check` read the trimmed one. The box keeps what's typed. A record's text nobody touched goes as it came, and an edit that only adds spaces isn't a change. `trim: false` sends them, for a code where they count; a password always does. Don't add a schema with `.trim()`.
- `transient: true` is any other field only in the form: `check` reads it, and it's never sent.
- `hidden: { refund: (values, { row, session }) => … }` gets the row the form acts on; there is none in a global or bulk action.
- `input` takes fields, not a schema: a `z.object` there doesn't compile. `app-sdk migrate` rewrites one written for 0.12 (`references/migrating-0.13.md`).
- A row action opens its form with those fields. To pick fields or bring your own for one table, pass `{ action, fields, form }` in `ResourceTable`'s or `ResourceRowActions`' `actions`, or `fields` and `form` to `ResourceActionButton` (its children stay the button's content).

For your own markup, `useActionForm(action, { on, partial, values })` gives `fields`, `submit(values)` (it never rejects: `run`'s result, `{ ok: true, value, message }` or `{ ok: false, reason, fields, root }` `pending` when the backend holds it, and `partial` when the form stays open), `fieldErrors`, `rootError`, `message`, `partial`, `retry()` and `reset()`.

It needs no `DataLayer`: `useActionForm(refund, { on: order, as: app.as(user) })` decides and runs as that user, with the action's `can` and the app's audit, in the app's language, on the nearest `QueryClient` or its own; inside a `DataLayer`, `as` defaults to its session. For checkboxes of your own, `useSelection(rows)` keeps the chosen ids (`toggle(row)`, `toggleAll()`, `clear()`, `all` and `some` for the header's box, `rows` among the ones given), and its `select` is what `useBulkAction(action, { selection })` takes, so the rows that failed stay chosen. Rows without an `id` take `useSelection(rows, { id: (row) => row.code })`.

For a form that isn't about a resource and runs no action (a filter panel, a local calculator), use Eskais UI's `Form` and `FormField` (see the forms reference of the `eskais-ui` skill), with `NativeSelect options placeholder` inside a field rather than a `<select>` of your own, which agents can't set. A password change or a contact message is an action: use `ActionForm`.

## A recurring series: repeat, taken dates, this and following

A booking, a shift or a class that repeats is one create with a `recurrence` field. Never write the frequency select, the 409 dates or the retry by hand:

```ts
// admin/bookings.ts
import { data, defineAction, defineResource, defineValues, restService, Stage } from "@eskais/app-sdk"
import { SeriesScope } from "@eskais/app-sdk/features"
import { z } from "zod/mini"

import { choice, date, number, recurrence } from "@/components/ui/fields"

const scope = defineValues({
  [SeriesScope.single]: "This one only",
  [SeriesScope.following]: "This and the following ones",
})

export const bookings = defineResource("bookings", {
  one: "Booking",
  other: "Bookings",
  service: restService("/api/bookings"),
  title: (row) => row.date,
  fields: {
    id: number(),
    date: date({ label: "Date", required: true }),
    repeat: recurrence({ label: "Repeats", only: Stage.create, nullable: true, series: { start: "date" } }),
    seriesId: data(z.nullable(z.string())),
  },
})

export const cancelBooking = defineAction(bookings, {
  id: "bookings.cancel",
  label: "Cancel",
  input: { scope: choice(scope, { label: "Which ones" }) },
  defaults: { scope: SeriesScope.single },
  hidden: { scope: (_values, { row }) => row.seriesId === null },
  request: { path: "{id}/cancel" },
})
```

- The field is "Doesn't repeat / Every day / Every week", then a last date or a number of dates, and with `series.start` "6 dates, the last on 30 Dec 2026". It sends `repeat: { frequency, interval?, until? | count? }` (a `Recurrence`) with the create, nothing when it doesn't repeat.
- A 409 whose body lists the taken dates (`{ conflicts: ["2026-12-08", { date, reason }] }`, or `conflictingDates`, `dates`) shows them in the form with "Save available dates only", which sends the body again with `skipConflicts: true`. Another flag is `series: { skip: "force" }`; another body, `series: { skip: (body) => ({ ...body, mode: "available" }) }`.
- An answer of `{ items, skipped }` toasts "4 saved; 2 dates skipped"; one record saves as usual.
- Outside these blocks, the taken dates are in the error's `ServiceError.cause`. An action that books (not a create) uses `ActionForm partial` with `retry.input: { skipConflicts: true }` instead.
- Words are the catalog's `series.*`, in English and Spanish.

## Lines and nested bodies: an order with its lines

A record saved with its lines in one body (`{ supplier, lines: [{ productId, quantity, unitCost }] }`) keeps them in a `lines` field. Each line's fields are field functions, and the form draws them as a table:

```ts
// admin/purchase-orders.ts
import { defineResource, Loaded, quantityTimes, restService } from "@eskais/app-sdk"

import { lines, money, number, relation, text } from "@/components/ui/fields"

import { products } from "./products"

export const purchaseOrders = defineResource("purchase-orders", {
  one: "Purchase order",
  other: "Purchase orders",
  service: restService("/api/purchase-orders"),
  title: (row) => row.number,
  fields: {
    id: number(),
    number: text({ label: "Number", readOnly: true }),
    supplier: text({ label: "Supplier", required: true }),
    lines: lines(
      {
        productId: relation(() => products, { label: "Product", show: "name", load: true, required: true }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        unitCost: money({ label: "Unit cost", required: true, min: 0 }),
      },
      {
        label: "Lines",
        required: true,
        loaded: Loaded.detail,
        column: false,
        total: { amount: quantityTimes("unitCost") },
      },
    ),
  },
})
```

- `loaded: Loaded.detail` says the list doesn't bring them. Leave it out when it does.
- `total` adds a running total under them.
- Lines are added, removed and moved up or down from the keyboard. Agents use the lines' group: `add({ productId, quantity })`, `remove(2)`, `moveUp(2)`, `moveDown(2)`, refused with why.
- The server's error on a line, `lines[2].quantity` as Spring writes it or `lines.2.quantity`, shows on that cell; one at `lines` ("Add at least one line.") under the table.
- Without a `layout`, lines are a table, and groups on a narrow screen. `layout: LinesLayout.groups` always draws each line as a group named "Line 1" with plain field labels (Product, Quantity), instead of table rows whose cells are named "Product 1". Add line puts the focus in the new line's first field and Remove line gives it back to Add line.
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

import { defineWords } from "@eskais/app-sdk"
import { defineConsent, defineFlow, DraftPersist, FlushOn, type ConsentRecord } from "@eskais/app-sdk/features"
import { useText } from "@eskais/app-sdk/react"
import { z } from "zod"

import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { ResourceFlow } from "@/components/ui/resource-flow"

import { customers, customerStatus } from "./resources"

const words = defineWords("new-customer", {
  title: "New customer",
  done: "The customer is ready.",
  name: "Name",
  email: "Email",
  country: "Country",
  taxId: "Tax ID",
  taken: "There is a customer with this email.",
})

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
          { filter: {}, search: values.email, sort: [], size: 1, position: { page: 1 } },
          { signal },
        )
        return found.items.length === 0 || { allowed: false, reason: words.taken }
      },
    },
    { id: "billing", fields: ["countryId", "taxId"], skip: (values) => values.countryId === undefined },
    { id: "terms", consents: [termsOfService] },
  ],
  run: ({ terms: _terms, ...values }, context) =>
    customers.service.create({ ...values, status: customerStatus.values.active }, context),
})

export function NewCustomerScreen({ userId }: { userId: string }) {
  const t = useText()
  return (
    <ResourceFlow
      flow={newCustomerFlow}
      label={t(words.title)}
      progressKey={userId}
      completed={<p>{t(words.done)}</p>}
      steps={{
        details: (
          <>
            <FormField name="name" label={t(words.name)}>
              <Input autoComplete="organization" />
            </FormField>
            <FormField name="email" label={t(words.email)}>
              <Input type="email" autoComplete="email" />
            </FormField>
          </>
        ),
        billing: (
          <>
            <FormField name="countryId" label={t(words.country)}>
              <Input inputMode="numeric" />
            </FormField>
            <FormField name="taxId" label={t(words.taxId)}>
              <Input />
            </FormField>
          </>
        ),
      }}
    />
  )
}
```

- A guard answers `true` (or nothing) to go on, or a refusal with its reason. One guard runs at a time.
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

import { DraftPersist, DraftStatus, FlushOn } from "@eskais/app-sdk/features"
import { useDraft } from "@eskais/app-sdk/features/react"
import { useText } from "@eskais/app-sdk/react"

import { Textarea } from "@/components/ui/textarea"

export function NoteEditor({ orderId }: { orderId: number }) {
  const t = useText()
  const note = useDraft<{ text: string }>({
    key: `order-note:${String(orderId)}`,
    persist: DraftPersist.local,
    guard: true,
    flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  })
  return (
    <Textarea aria-label={t("orders.note")} aria-busy={note.status === DraftStatus.saving} {...note.bind("text")} />
  )
}
```

`useDraft` returns the snapshot (`dirty`, `stored`, `status`, `error`) beside `draft`, and the values: `value` is the last `change(values)`, or the draft `DraftRestore.auto` put back, typed `Partial` since `bind` fills one field at a time, or whole once `useDraft(options, initial)` gets initial values, and `bind("text")` spreads one text field of them on an `Input` or `Textarea` (`bind()` when the draft is a string), saving on blur. `draft.load()` reads a stored draft, `checkRestore()` says whether there is one, `restore()` hands it over once (and throws the tagged refusal when there is none), and `discard()` forgets it. Outside React, `draft.attach({ router, session, ask })` guards and listens for `flushOn` from an effect and returns the detach.

`restore: DraftRestore.auto` puts a stored draft back as it loads instead of offering it: `useDraft` returns it as `restored`. Without a `DataLayer` (a page with no router or session), `useDraftState(draft, initial)` keeps the values in the draft itself: it loads, restores with `auto` unless the person typed first, saves on each `set`, and `discard()` shows `initial` again.

```tsx
// admin/quick-note.tsx
"use client"

import { defineDraft, DraftPersist, DraftRestore } from "@eskais/app-sdk/features"
import { useDraftState } from "@eskais/app-sdk/features/react"

import { Input } from "@/components/ui/input"

type Note = { title: string }

const noteDraft = defineDraft<Note>({ key: "note:new", persist: DraftPersist.local, restore: DraftRestore.auto })

export function QuickNote({ label }: { label: string }) {
  const { values, set } = useDraftState(noteDraft, { title: "" })
  return <Input aria-label={label} value={values.title} onChange={(event) => set({ title: event.target.value })} />
}
```

## Gated by state: the action's `can`

A record's state can gate a feature, not only a permission: a customer can't be invoiced without a tax id. That is the action's `can`: the button turns off with the reason, and an agent's call fails with it.

```tsx
// admin/invoicing.tsx
"use client"

import { defineAction } from "@eskais/app-sdk"
import { useAction, useLocalized } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"

import { Permission } from "./permissions"
import { customers, type Customer } from "./resources"

export const issueInvoice = defineAction(customers, {
  id: "customers.issueInvoice",
  label: "Issue an invoice",
  can: ({ has, row }) =>
    has(Permission.invoicesIssue) && ((row?.taxId ?? "") !== "" || { allowed: false, reason: "Add the tax ID first." }),
  run: async (customer, _input, { signal }) => {
    await fetch("/api/invoices", { method: "POST", body: JSON.stringify({ customerId: customer.id }), signal })
  },
})

export function InvoiceButton({ customer }: { customer: Customer }) {
  const action = useLocalized(issueInvoice)
  const invoice = useAction(issueInvoice, { on: customer })
  return <Button {...invoice.props}>{action.label}</Button>
}
```

Who may invoice at all is a permission the backend sends in `GET /me`, asked first in the same `can`: without it the button is off with the catalog's "no permission" (`references/permissions-and-nav.md`). Return `Hidden` instead of `false` to leave it out.

## Versioned acceptance: `defineConsent`

A consent is a checkbox whose value is the record your server keeps, `{ document, version, acceptedAt }`. A newer `version` asks again.

```tsx
// admin/sign-up.tsx
"use client"

import { defineConsent, withConsents } from "@eskais/app-sdk/features"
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
