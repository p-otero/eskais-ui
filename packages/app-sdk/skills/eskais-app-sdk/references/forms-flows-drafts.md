# Forms, flows, drafts, capabilities and consents

## A record's form: `ResourceForm`

Don't build a create or edit form for a resource by hand. `ResourceForm` draws the resource's fields from its schema and `fields`, and comes with:

- the schema's checks, and server field errors on their fields;
- relations as comboboxes, and uploads with progress;
- a draft and a warning before changes are lost;
- the edit-conflict dialog;
- an order's lines, with a total and each line's server errors.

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
- A field takes `as`, `readOnly`, `hidden` (a function of the values), `only` (create or edit), `colSpan` and `requires`, plus `upload` for a file (see `references/files.md`).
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

A form that asks for an action's input (a reason, a date) needs no form of yours either. Give the action an `input` schema and `ResourceActionButton` opens a `FormDialog` for it (see `references/actions-and-errors.md`).

For a form that isn't about a resource (a contact form, a password change), use Eskais UI's `Form` and `FormField` (see the forms reference of the `eskais-ui` skill), and submit through an action or `useResourceMutations`.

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
- A line field's `resource` makes its id a combobox; `as` sets any other control. `total` adds a running total, formatted in the `DataLayer`'s language.
- Lines are added, removed and moved up or down from the keyboard. Agents use the lines' group: `add({ productId, quantity })`, `remove(2)`, `moveUp(2)`, `moveDown(2)`, refused with why.
- The server's error on a line, `lines[2].quantity` as Spring writes it or `lines.2.quantity`, shows on that cell; one at `lines` ("Add at least one line.") under the table. `fieldPathOf` reads both forms the same.
- `layout: LinesLayout.groups` on the field draws each line as a group named "Line 1" with plain field labels (Product, Quantity), instead of table rows whose cells are named "Product 1". Add line puts the focus in the new line's first field and Remove line gives it back to Add line.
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
  onComplete: ({ terms: _terms, ...values }, context) =>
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
- Moves (`next`, `back`, `goTo`, `complete`) resolve to `true` or a refusal; they never throw for a refused move. `complete` checks every step, then runs `onComplete`.
- `forget` lists fields that are never stored (a password, an id number). `progressKey` keeps two people's progress apart on one browser.
- Step labels come from `flows.<flow>.steps.<step>` in the catalog, and descriptions from `flows.<flow>.descriptions.<step>`.
- Agents get `next`, `back`, `goTo` and `complete`, which fail with the reason.
- `useFlow(flow, { key })` gives the same run to a wizard UI of your own.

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
  const { draft, snapshot } = useDraft<{ text: string }>({
    key: `order-note:${String(orderId)}`,
    persist: DraftPersist.local,
    guard: true,
    flushOn: [FlushOn.routeChange, FlushOn.pagehide, FlushOn.sessionEnd],
  })
  return (
    <Textarea
      aria-label={t("orders.note")}
      aria-busy={snapshot.status === DraftStatus.saving}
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

`draft.load()` reads a stored draft, `restore()` hands it over once, and `discard()` forgets it.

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
  requires: (customer) => (customer.taxId ?? "") !== "",
  reason: msg("customers.taxIdMissing"),
  permission: Op.write,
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
  const { enabled, reason } = useCapability(invoiceable, customer)
  return (
    <Button disabled={!enabled} tooltip={reason} onClick={onInvoice}>
      {action.label}
    </Button>
  )
}
```

The session's `permission` is asked first, and its refusal wins.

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
      <FormActions submitLabel={t("signUp.submit")} />
    </Form>
  )
}
```

`ConsentField` renders the catalog's `consent.accept` sentence with the document's link inside it. A required consent refuses to submit while unchecked. A flow step asks for consents with `consents: [terms]`.
