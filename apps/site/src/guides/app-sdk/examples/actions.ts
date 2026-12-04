import type { Example } from "../gallery"

export const actionExamples: readonly Example[] = [
  {
    title: "refund.ts",
    lead: "A partial refund that asks for the amount and the reason, checked by a schema before it runs.",
    code: `const refundInput = z.object({ amount: z.number().positive(), reason: z.string().min(3) })

export const refundOrder = defineAction<Order, z.infer<typeof refundInput>>({
  id: "orders.refund",
  resource: orders,
  scope: ActionScope.row,
  input: refundInput, // a form dialog from the schema; an agent passes { input }
  can: (row) => (row && row.status === OrderStatus.paid ? true : { allowed: false, reason: msg("orders.notPaid") }),
  run: (target, { amount, reason }, context) => api.refund(idOf(target), { amount, reason }, context),
  idempotency: Idempotency.key,
  success: msg("orders.refunded"),
})`,
  },
  {
    title: "archive-ticket.ts",
    lead: "Archiving support tickets with an Undo in the toast that puts them back.",
    code: `export const archiveTickets = defineAction<Ticket>({
  id: "tickets.archive",
  resource: tickets,
  scope: [ActionScope.row, ActionScope.bulk],
  run: (target, _input, context) => setArchived(idsOf(target), true, context),
  undo: (target, _result, context) => setArchived(idsOf(target), false, context),
  success: msg("tickets.archived"), // "{count, plural, one {Ticket archived} other {# tickets archived}}"
  shortcut: "e",
})`,
  },
  {
    title: "close-month.ts",
    lead: "A global action on the invoices page: close the month, once, with a destructive confirmation.",
    code: `export const closeMonth = defineAction({
  id: "invoices.closeMonth",
  resource: invoices,
  scope: ActionScope.global, // a header button and a palette command, no rows
  requires: Op.configure,
  concurrency: Concurrency.block, // a second press while it runs is refused, with why
  confirm: { tone: Tone.destructive, title: msg("invoices.closeTitle"), description: msg("invoices.closeDescription") },
  run: (_target, _input, context) => api.closeMonth(context),
  invalidates: () => [invoices, payments],
})`,
  },
  {
    title: "resend-invite.ts",
    lead: "Resending a team member's invitation, only while it's still pending, with the result's time for a cooldown.",
    code: `export const resendInvite = defineAction<Member, void, { nextAvailableAt: string }>({
  id: "members.resendInvite",
  resource: members,
  can: (row) => (row?.status === MemberStatus.invited ? true : { allowed: false, reason: msg("members.alreadyJoined") }),
  run: (target, _input, context) => api.resendInvite(idOf(target), context),
  feedback: { success: Feedback.silent }, // the button says it instead of a toast
})`,
  },
]

export const bulkExamples: readonly Example[] = [
  {
    title: "reassign.ts",
    lead: "Moving the selected tickets to another agent, chosen once for all of them.",
    code: `export const reassign = defineBulkAction<Ticket, { assigneeId: number }>({
  id: "tickets.reassign",
  resource: tickets,
  input: z.object({ assigneeId: z.number() }),
  each: (ticket, { assigneeId }, context) => tickets.service.update(ticket.id, { assigneeId }, context),
  success: msg("tickets.reassigned"), // given { count } of the rows that changed
})`,
  },
  {
    title: "restock.ts",
    lead: "Restocking items four at a time; the ones the supplier rejects stay selected with their reasons.",
    code: `export const restock = defineBulkAction<Item>({
  id: "inventory.restock",
  resource: items,
  parallel: 4,
  can: (item) => (item?.discontinued ? { allowed: false, reason: msg("inventory.discontinued") } : true),
  each: (item, _input, context) => api.reorder(item.sku, item.reorderQuantity, context),
})`,
  },
  {
    title: "cancel-subscriptions.ts",
    lead: "Cancelling subscriptions, safe to repeat, so a failed row can run again without charging twice.",
    code: `export const cancelSubscriptions = defineBulkAction<Subscription>({
  id: "subscriptions.cancel",
  resource: subscriptions,
  idempotency: Idempotency.idempotent,
  confirm: { tone: Tone.destructive, title: msg("subscriptions.cancelTitle") },
  each: (row, _input, context) => subscriptions.service.update(row.id, { status: SubscriptionStatus.cancelled }, context),
  optimistic: (row) => ({ ...row, status: SubscriptionStatus.cancelled }),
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
      <ResourceActionButton action={sendInvoice} target={{ kind: ActionTargetKind.row, row: invoice }} />
      <ResourceActionButton action={voidInvoice} target={{ kind: ActionTargetKind.row, row: invoice }} variant="destructive" />
    </>
  ),
}`,
  },
  {
    title: "approvals-toolbar.tsx",
    lead: "Approve the selected requests from your own toolbar, off with the reason when one of them can't be.",
    code: `<ResourceActionButton
  action={approveRequests}
  target={{ kind: ActionTargetKind.rows, rows: selected }}
  onDone={() => setSelected([])}
>
  {t("approveSelected", { count: selected.length })}
</ResourceActionButton>`,
  },
]

export const errorExamples: readonly Example[] = [
  {
    title: "errors.ts",
    lead: "An inventory API's own codes, classified and worded, and a stock conflict shown as a dialog.",
    code: `export const errors = defineErrors({
  codes: {
    out_of_stock: { reason: ErrorReason.conflict, message: msg("inventory.outOfStock"), feedback: Feedback.dialog },
    sku_taken: { reason: ErrorReason.validation, message: msg("inventory.skuTaken") },
  },
  mutations: { success: Feedback.toast },
})`,
  },
  {
    title: "retries.ts",
    lead: "A flaky reporting service: more retries, a longer wait, and no toast for a timeout the list shows inline.",
    code: `export const errors = defineErrors({
  retry: { attempts: 4, delay: (attempt) => Math.min(8_000, 500 * 2 ** attempt) },
  reasons: { [ErrorReason.timeout]: { feedback: Feedback.inline, message: msg("reports.slow") } },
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
  toast.error(errors.text(error, locale))
}`,
  },
]

export const dialogExamples: readonly Example[] = [
  {
    title: "delete-member.tsx",
    lead: "Removing a team member asks first; the destructive button carries data-agent-confirm.",
    code: `const sure = await dialogs.confirm({
  title: msg("members.removeTitle"),
  description: msg("members.removeDescription", { name: member.name }),
  confirmLabel: msg("members.remove"),
  destructive: true,
})
if (sure) await remove(member.id)`,
  },
  {
    title: "hold-shipment.tsx",
    lead: "Putting a shipment on hold needs a reason; Cancel or Escape leaves it moving.",
    code: `const reason = await dialogs.prompt({
  title: msg("shipments.holdTitle"),
  label: msg("shipments.holdReason"),
  required: true,
})
if (reason !== null) await holdShipment(shipment.id, reason)`,
  },
  {
    title: "export-ready.tsx",
    lead: "Telling someone their export is on its way, after the job started.",
    code: `await dialogs.alert({ title: msg("reports.exportStarted"), description: msg("reports.exportEmail") })`,
  },
]
