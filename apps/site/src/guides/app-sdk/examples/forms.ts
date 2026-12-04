import type { Example } from "../gallery"

export const draftExamples: readonly Example[] = [
  {
    title: "ticket-reply.tsx",
    lead: "A support reply that survives a closed tab and an idle sign-out, kept per ticket in this browser.",
    code: `const replyDraft = defineDraft<{ body: string }>({
  key: () => \`reply:\${ticketId}\`,
  persist: DraftPersist.local,
  ttl: 7 * 24 * 60 * 60_000, // a week; older drafts are dropped
  flushOn: [FlushOn.pagehide, FlushOn.sessionEnd],
})

const stored = await replyDraft.load() // { values, savedAt } or undefined: offer "Restore your reply?"`,
  },
  {
    title: "invoice-edit.tsx",
    lead: "Editing an invoice asks before leaving with unsaved lines, through the app's router and the tab.",
    code: `<ResourceForm
  resource={invoices}
  id={id}
  draft={{ guard: true, persist: DraftPersist.memory, flushOn: [FlushOn.routeChange] }} // keyed by the record
/>`,
  },
  {
    title: "notes-status.tsx",
    lead: "Private notes on a customer that save as you type, with a Saved hint from the status.",
    code: `const { draft, snapshot } = useDraft<Notes>({ key: \`notes:\${customer.id}\`, persist: notesStore })

<Textarea onChange={(event) => draft?.change({ text: event.target.value })} onBlur={() => void draft?.flush()} />
<p aria-live="polite">{snapshot.status === DraftStatus.saved ? t("saved") : snapshot.status === DraftStatus.saving ? t("saving") : null}</p>`,
  },
]

export const flowExamples: readonly Example[] = [
  {
    title: "new-member.ts",
    lead: "Inviting a team member: who they are, their role and teams, then a summary; the email must be new.",
    code: `export const inviteMember = defineFlow<Invite>({
  id: "inviteMember",
  schema: invite,
  initial: { role: Role.agent, teams: [] },
  steps: [
    {
      id: "person",
      fields: ["name", "email"],
      guard: async ({ email }, { signal }) =>
        (await members.service.list({ filter: { email }, sort: [], size: 1, position: { page: 1 } }, { signal })).items
          .length === 0 || { allowed: false, reason: msg("members.emailTaken") },
    },
    { id: "access", fields: ["role", "teams"] },
    { id: "review" },
  ],
  onComplete: (values, context) => api.invite(values, context),
})`,
  },
  {
    title: "return-request.ts",
    lead: "A return: the items, a reason, and a pickup address that's skipped when the customer drops it off.",
    code: `export const returnRequest = defineFlow<Return>({
  id: "returnRequest",
  schema: returnSchema,
  persist: DraftPersist.local,
  steps: [
    { id: "items", fields: ["lines"] },
    { id: "reason", fields: ["reason", "method"] },
    { id: "pickup", fields: ["address", "slot"], skip: (values) => values.method === ReturnMethod.dropOff },
  ],
  onComplete: (values, context) => returns.service.create(values, context),
})`,
  },
  {
    title: "supplier-onboarding.ts",
    lead: "A supplier's onboarding, keyed by the signed-in user, without keeping the bank account in the draft.",
    code: `export const supplierOnboarding = defineFlow<Supplier>({
  id: "supplierOnboarding",
  schema: supplier,
  persist: DraftPersist.local,
  forget: ["iban"], // never written to the browser's storage
  steps: [
    { id: "company", fields: ["legalName", "taxId"] },
    { id: "bank", fields: ["iban"] },
    { id: "terms", consents: [supplierTerms] },
  ],
  onComplete: (values, context) => suppliers.service.create(values, context),
})

const flow = useFlow(supplierOnboarding, { key: session.user.id })`,
  },
]

export const capabilityExamples: readonly Example[] = [
  {
    title: "ship-order.ts",
    lead: "An order ships only with a delivery address; the button says so, and so does an agent's failed step.",
    code: `export const shippable = defineCapability<Order>({
  id: "orders.shippable",
  requires: (order) => order.shipping !== undefined,
  reason: msg("orders.noAddress"),
  permission: Op.write,
})

export const ship = defineAction<Order>({ id: "orders.ship", resource: orders, capabilities: [shippable], run: shipOrders })`,
  },
  {
    title: "billing-ready.ts",
    lead: "Sending invoices needs the company's billing details set up, a state of the app rather than of a row.",
    code: `export const billingReady = defineCapability({
  id: "billing.ready",
  requires: () => company.billing.taxId !== "" && company.billing.iban !== "",
  reason: msg("billing.setUpFirst"),
})

const { enabled, reason } = useCapability(billingReady, undefined)
<Button disabled={!enabled} focusableWhenDisabled tooltip={reason}>{t("sendInvoices")}</Button>`,
  },
  {
    title: "approve-limit.ts",
    lead: "Approving a purchase order needs a budget line with enough left, checked per row in the table.",
    code: `export const withinBudget = defineCapability<PurchaseOrder>({
  id: "purchaseOrders.withinBudget",
  requires: (po) => po.amount <= po.budget.remaining,
  reason: msg("purchaseOrders.overBudget"),
  permission: Op.approve,
})`,
  },
]

export const consentExamples: readonly Example[] = [
  {
    title: "dpa.tsx",
    lead: "A data processing agreement a company admin accepts before inviting their team.",
    code: `const dpa = defineConsent({ document: "dpa", version: "2026-09", href: "/legal/dpa", title: msg("consents.dpa") })

<Form schema={withConsents(workspaceSchema, [dpa])} onSubmit={createWorkspace}>
  <FormField name="name" label={t("workspace")}><Input /></FormField>
  <ConsentField consent={dpa} showVersion />
</Form>`,
  },
  {
    title: "marketing.tsx",
    lead: "An optional marketing opt-in beside the required terms; leaving it unchecked doesn't block the form.",
    code: `const marketing = defineConsent({ document: "marketing", version: "1", href: "/legal/marketing", required: false })

<ConsentField consent={terms} />
<ConsentField consent={marketing} />`,
  },
  {
    title: "terms-update.ts",
    lead: "New terms: anyone whose stored acceptance is for an older version is asked again.",
    code: `const accepted = customer.consents.find((record) => record.document === terms.document)
const mustAccept = !terms.isAccepted(accepted) || accepted.version !== terms.version

// After they accept
await customers.service.update(customer.id, { consents: [...others, terms.accept()] }, context)`,
  },
]
