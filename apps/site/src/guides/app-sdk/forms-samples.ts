export const draftGuard = `import { DraftPersist, FlushOn } from "@eskais/app-sdk"

// Asks before the edits are lost (the tab, and in-app navigation through the DataLayer's router, with
// useDialogs' confirm in its words), keeps them in this browser, and saves at once when the person goes back,
// changes route, is signed out for being idle or leaves the page.
<ResourceForm
  resource={orders}
  id={id}
  draft={{
    guard: true,
    persist: DraftPersist.local,
    flushOn: [FlushOn.back, FlushOn.routeChange, FlushOn.sessionEnd, FlushOn.pagehide],
  }}
/>

// A form of your own: useDraft gives the same, and the status for a "Saved" hint
const { draft, status } = useDraft<Values>({ key: \`notes:\${id}\`, guard: true, flushOn: [FlushOn.pagehide] })
draft?.change(values) // the latest values; DraftStatus.dirty
await draft?.flush() // one save at a time, the latest one after it, and none when nothing changed
status // DraftStatus.idle | dirty | saving | saved | error`

export const flowCode = `import { defineConsent, defineFlow, DraftPersist, msg } from "@eskais/app-sdk"

export const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

export const newCustomer = defineFlow<NewCustomer>({
  id: "newCustomer",
  schema: newCustomerSchema, // each step checks only its fields of it
  persist: DraftPersist.local, // a reload resumes, and leaving a begun flow asks first
  steps: [
    {
      id: "details",
      fields: ["name", "email"],
      guard: async (values, { signal }) =>
        (await emailIsFree(values.email, signal)) || { allowed: false, reason: msg("customers.emailTaken") },
    },
    { id: "company", fields: ["taxId"], skip: (values) => values.kind !== "company" },
    { id: "terms", consents: [terms] },
  ],
  run: (values, context) => customers.service.create(values, context),
})`

export const flowScreen = `import { ResourceFlow } from "@/components/ui/resource-flow"

<ResourceFlow
  flow={newCustomer}
  label={t("title")}
  steps={{ details: <DetailsFields />, company: <CompanyFields /> }} // FormFields; the terms step needs none
  completed={<Created />}
/>

// Without the block: useFlow(newCustomer) is the snapshot (step, steps, issues, refusal, resumed…) and its run
const flow = useFlow(newCustomer)
await flow.run.next() // true, or { allowed: false, reason, kind, issues }`

export const capabilityCode = `import { defineAction, defineCapability, msg } from "@eskais/app-sdk"
import { useCapability } from "@eskais/app-sdk/react"

export const invoiceable = defineCapability<Customer>({
  id: "customers.invoiceable",
  can: (customer) => Boolean(customer.taxId),
  reason: msg("customers.taxIdMissing"),
  requires: Op.write, // asked first, through definePermissions
})

export const issueInvoice = defineAction<Customer>({
  id: "customers.issueInvoice",
  resource: customers,
  capabilities: [invoiceable], // off with the reason; an agent's call fails with it
  run: (target, _input, context) => invoices.issue(target, context),
})

// Anywhere else: a button and its tooltip
const { allowed, reason } = useCapability(invoiceable, customer)`

export const consentCode = `import { defineConsent, withConsents } from "@eskais/app-sdk"
import { ConsentField } from "@/components/ui/resource-consent"

const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

<Form schema={withConsents(signupSchema, [terms])} onSubmit={signUp}>
  …
  <ConsentField consent={terms} />
</Form>
// onSubmit gets terms: { document: "terms", version: "2026-11", acceptedAt: "2026-12-04T09:30:00.000Z" }

// The catalog words it around the link, so no language glues a sentence together:
// "consent": { "accept": "I accept the <link>{document}</link>", "required": "Accept the {document} to continue." }`

export const linesCode = `import { defineResource, embeds, quantityTimes, restService } from "@eskais/app-sdk"

type PurchaseOrderInput = { supplier: string; lines: { productId: number; quantity: number; unitCost: number }[] }

export const purchaseOrders = defineResource<PurchaseOrder>()({
  key: "purchase-orders",
  schema: purchaseOrder,
  createSchema: purchaseOrderInput,
  // The service's create and update take the nested body, so useResourceMutations and ResourceForm do too.
  service: restService<PurchaseOrder, number, Filter, PurchaseOrderInput, PurchaseOrderInput>("/api/purchase-orders"),
  relations: { lines: embeds(z.array(purchaseOrderLine)) },
  fields: [
    { key: "supplier" },
    {
      key: "lines", // a ResourceLines table in ResourceForm
      fields: [{ key: "productId", resource: () => products }],
      total: { amount: quantityTimes("unitCost"), currency: "EUR" },
    },
  ],
})

const { create } = useResourceMutations(purchaseOrders)
await create({ supplier: "Greenhill", lines: [{ productId: 4, quantity: 300, unitCost: 0.3 }] })`

export const minorUnitsCode = `import { defineResource, embeds, quantityTimes } from "@eskais/app-sdk"

export const orders = defineResource<Order>()({
  key: "orders",
  schema: order, // total: z.int().min(100), in cents
  service: orderService,
  relations: { lines: embeds(z.array(orderLine)) },
  columns: [{ key: "number" }, { key: "total", minorUnits: true, currency: (row) => row.currency }],
  fields: [
    { key: "currency" },
    { key: "total" }, // its column's currency and cents
    {
      key: "lines",
      fields: [{ key: "price", minorUnits: true, currency: (_line, record) => String(record.currency) }],
      total: { amount: quantityTimes("price") },
    },
  ],
})`
