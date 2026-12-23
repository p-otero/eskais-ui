export const draftGuard = `import { DraftPersist, FlushOn } from "@eskais/app-sdk/features"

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

export const flowCode = `import { defineConsent, defineFlow, DraftPersist } from "@eskais/app-sdk/features"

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
        (await emailIsFree(values.email, signal)) || { allowed: false, reason: "This email is already registered." },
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

export const conditionCode = `import { defineAction } from "@eskais/app-sdk"
import { useAction } from "@eskais/app-sdk/react"

export const issueInvoice = defineAction(customers, {
  id: "customers.issueInvoice",
  label: "Issue an invoice",
  // who may, from GET /me, and whether this customer lets it happen now
  can: ({ has, row }) =>
    has(Permission.invoicesIssue) &&
    (Boolean(row?.taxId) || { allowed: false, reason: "The customer has no tax ID." }),
  run: (customer, _input, context) => invoices.issue(customer.id, context),
})

// Anywhere else: a button and its tooltip
const { decision } = useAction(issueInvoice, { on: customer })
const refused = decision.kind === DecisionKind.denied ? decision.reason : undefined`

export const consentCode = `import { defineConsent, withConsents } from "@eskais/app-sdk/features"
import { ConsentField } from "@/components/ui/resource-consent"

const terms = defineConsent({ document: "terms", version: "2026-11", href: "/legal/terms" })

<Form schema={withConsents(signupSchema, [terms])} onSubmit={signUp}>
  …
  <ConsentField consent={terms} />
</Form>
// onSubmit gets terms: { document: "terms", version: "2026-11", acceptedAt: "2026-12-04T09:30:00.000Z" }

// The catalog words it around the link, so no language glues a sentence together:
// "consent": { "accept": "I accept the <link>{document}</link>", "required": "Accept the {document} to continue." }`

export const linesCode = `import { data, defineResource, quantityTimes, restService } from "@eskais/app-sdk"

import { lines, money, number, relation, text } from "@/components/ui/fields"

export const purchaseOrders = defineResource("purchase-orders", {
  one: "Purchase order",
  other: "Purchase orders",
  service: restService("/api/purchase-orders"),
  title: (row) => row.supplier,
  fields: {
    id: number(),
    supplier: text({ label: "Supplier", required: true }),
    lines: lines(
      {
        productId: relation(() => products, { label: "Product", show: "name", load: true, required: true }),
        quantity: number({ label: "Quantity", required: true, integer: true, min: 1 }),
        unitCost: money({ label: "Unit cost", required: true }),
      },
      { label: "Lines", total: { amount: quantityTimes("unitCost") } }, // a running total under them
    ),
  },
})

const { create } = useResourceMutations(purchaseOrders)
await create({ supplier: "Greenhill", lines: [{ productId: 4, quantity: 300, unitCost: 30 }] })`

export const minorUnitsCode = `import { defineApp, MoneyUnits } from "@eskais/app-sdk"
import { money } from "@/components/ui/fields"

// Once for the app: 1234 is 12.34 €. MoneyUnits.major when the backend sends 12.34.
export const app = defineApp({
  resources: [orders],
  money: { currency: "EUR", units: MoneyUnits.minor },
})

export const amounts = {
  total: money({ label: "Total", min: 100 }), // 1 € or more
  paid: money({ label: "Paid", currencyField: "currency" }), // each order's own currency
  fee: money({ label: "Fee", currency: "USD", units: MoneyUnits.major }), // a field that differs
}`
