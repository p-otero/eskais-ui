import type { Example } from "../gallery"

export const actionExamples: readonly Example[] = [
  {
    title: "refund.ts",
    lead: "A partial refund that asks for the amount and the reason, checked before it runs.",
    code: `export const refundOrder = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  // a form dialog for a person; an agent passes { input }
  input: {
    amount: money({ label: "Amount", required: true, min: 1 }),
    reason: text({ label: "Reason", required: true, minLength: 3 }),
  },
  can: ({ row }) => row?.status === orderStatus.values.paid || { allowed: false, reason: "The order isn't paid." },
  request: { path: "{id}/refund" }, // POST /api/orders/42/refund with the input
  idempotency: Idempotency.key,
  success: "Order refunded.",
})`,
  },
  {
    title: "archive-ticket.ts",
    lead: "Archiving support tickets with an Undo in the toast that puts them back.",
    code: `export const archiveTickets = defineBulkAction(tickets, {
  id: "tickets.archive",
  label: "Archive",
  batch: (rows, _input, context) => setArchived(rows, true, context),
  undo: (rows, _result, context) => setArchived(rows, false, context),
  success: "{count, plural, one {Ticket archived} other {# tickets archived}}",
  shortcut: "e",
})`,
  },
  {
    title: "close-month.ts",
    lead: "A global action on the invoices page: close the month, once, with a destructive confirmation.",
    code: `export const closeMonth = defineAction(invoices, {
  id: "invoices.closeMonth",
  label: "Close the month",
  scope: ActionScope.global, // a header button and a palette command, no rows
  can: ({ has }) => has(Permission.invoicesClose), // a permission name GET /me sends
  concurrency: Concurrency.block, // a second press while it runs is refused, with why
  confirm: { tone: Tone.destructive, title: "Close this month?", description: "Its invoices can't change after that." },
  run: (_input, context) => api.closeMonth(context),
  invalidates: () => [invoices, payments],
})`,
  },
  {
    title: "resend-invite.ts",
    lead: "Resending a team member's invitation, only while it's still pending, with the result's time for a cooldown.",
    code: `export const resendInvite = defineAction(members, {
  id: "members.resendInvite",
  label: "Resend the invitation",
  can: ({ row }) => row?.status === memberStatus.values.invited || { allowed: false, reason: "They have already joined." },
  run: (member, _input, context): Promise<{ nextAvailableAt: string }> => api.resendInvite(member.id, context),
  success: false, // the button says it instead of a toast
})`,
  },
]

export const bulkExamples: readonly Example[] = [
  {
    title: "reassign.ts",
    lead: "Moving the selected tickets to another agent, chosen once for all of them.",
    code: `export const reassign = defineBulkAction(tickets, {
  id: "tickets.reassign",
  label: "Reassign",
  input: { assignee: relation(() => members, { label: "To", show: "name", input: "assigneeId", required: true }) },
  request: { path: "{id}/assignee" }, // POST /api/tickets/7/assignee with { assigneeId } for each
  success: "{count, plural, one {# ticket reassigned} other {# tickets reassigned}}", // the rows that changed
})`,
  },
  {
    title: "restock.ts",
    lead: "Restocking items four at a time; the ones the supplier rejects stay selected with their reasons.",
    code: `export const restock = defineBulkAction(items, {
  id: "inventory.restock",
  label: "Restock",
  parallel: 4,
  can: ({ row }) => !row?.discontinued || { allowed: false, reason: "The supplier no longer sells it." },
  each: (item, _input, context) => api.reorder(item.sku, item.reorderQuantity, context),
})`,
  },
  {
    title: "cancel-subscriptions.ts",
    lead: "Cancelling subscriptions, safe to repeat, so a failed row can run again without charging twice.",
    code: `export const cancelSubscriptions = defineBulkAction(subscriptions, {
  id: "subscriptions.cancel",
  label: "Cancel",
  idempotency: Idempotency.idempotent,
  confirm: { tone: Tone.destructive, title: "Cancel these subscriptions?" },
  each: (row, _input, context) => subscriptions.service.update(row.id, { status: subscriptionStatus.values.cancelled }, context),
  optimistic: (row) => ({ ...row, status: subscriptionStatus.values.cancelled }),
})`,
  },
]

export const buttonExamples: readonly Example[] = [
  {
    title: "invoice-aside.tsx",
    lead: "Send and Void buttons beside an invoice's fields; Void confirms and carries data-agent-confirm.",
    code: `detail: {
  aside: (invoice) => (
    <>
      <ResourceActionButton action={sendInvoice} on={invoice} />
      <ResourceActionButton action={voidInvoice} on={invoice} variant="destructive" />
    </>
  ),
}`,
  },
  {
    title: "approvals-toolbar.tsx",
    lead: "Approve the selected requests from your own toolbar, off with the reason when one of them can't be.",
    code: `<ResourceActionButton
  action={approveRequests}
  on={selected}
  onSuccess={() => setSelected([])}
>
  {t(words.approveSelected({ count: selected.length }))}
</ResourceActionButton>`,
  },
]

export const errorExamples: readonly Example[] = [
  {
    title: "errors.ts",
    lead: "An inventory API's own codes, classified and worded, and a stock conflict shown as a dialog.",
    code: `export const errors = defineErrors({
  codes: {
    out_of_stock: { reason: ErrorReason.conflict, message: "There isn't enough stock.", place: FeedbackPlace.dialog },
    sku_taken: { reason: ErrorReason.validation, message: "Another item has this SKU." },
  },
})`,
  },
  {
    title: "retries.ts",
    lead: "A flaky reporting service: more retries, a longer wait, and no toast for a timeout the list shows inline.",
    code: `export const errors = defineErrors({
  retry: { attempts: 4, delay: (attempt) => Math.min(8_000, 500 * 2 ** attempt) },
  reasons: { [ErrorReason.timeout]: { place: FeedbackPlace.inline, message: "The report is taking longer than usual." } },
})`,
  },
  {
    title: "reauth.ts",
    lead: "Signing in again when the session expires mid-task: the failed save waits, then runs once more.",
    code: `export const errors = defineErrors({
  reauthenticate: async () => (await openSignInDialog()) === SignIn.done,
})`,
  },
  {
    title: "classify.ts",
    lead: "Your own code that calls an API words its failure the same way the blocks do.",
    code: `try {
  await api.exportLedger(month)
} catch (thrown) {
  const error = errors.classify(thrown)
  if (error.reason === ErrorReason.rateLimited) setRetryAt(error.retryAt)
  toast.error(errors.text(error))
}`,
  },
]

export const dialogExamples: readonly Example[] = [
  {
    title: "delete-member.tsx",
    lead: "Removing a team member asks first; the destructive button carries data-agent-confirm.",
    code: `const sure = await dialogs.confirm({
  title: "Remove this person?",
  description: words.losesAccess({ name: member.name }),
  confirmLabel: "Remove",
  tone: "destructive",
})
if (sure) await remove(member.id)`,
  },
  {
    title: "hold-shipment.tsx",
    lead: "Putting a shipment on hold needs a reason; Cancel or Escape leaves it moving.",
    code: `const reason = await dialogs.prompt({
  title: "Put this shipment on hold?",
  label: "Reason",
  required: true,
})
if (reason !== null) await holdShipment(shipment.id, reason)`,
  },
  {
    title: "export-ready.tsx",
    lead: "Telling someone their export is on its way, after the job started.",
    code: `await dialogs.alert({ title: "The export has started.", description: "I'll email it to you when it's ready." })`,
  },
]
