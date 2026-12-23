export const actionFormCode = `import { defineAction, defineValues, defineWords } from "@eskais/app-sdk"
import { choice, money } from "@/components/ui/fields"
import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"

export const refundReason = defineValues({ damaged: "Damaged", late: "Late", other: "Another reason" })
const words = defineWords("refund", {
  overTotal: "More than the order's total.",
  refunded: "Refunded order {number}.",
})

export const refundOrder = defineAction(orders, {
  id: "orders.refund",
  label: "Refund",
  input: {
    amount: money({ label: "Amount", required: true, min: 1 }),
    reason: choice(refundReason, { label: "Reason", required: true }),
  },
  defaults: (order) => ({ amount: order.total }),
  check: ({ amount }, { row }) => (amount > row.total ? { amount: words.overTotal } : undefined),
  request: { path: "{id}/refund" },
  success: (_result, { row }) => words.refunded({ number: row.number }),
})

// Inline: the sentence shows under it once it's done, and the defaults come back
<ActionForm action={refundOrder} on={order} defaults={{ reason: refundReason.values.late }} />

// In a dialog: it closes and toasts once done, and stays open on errors or a partial answer
<ActionFormDialog action={refundOrder} on={order} trigger="Refund" />

// An answer that isn't done keeps it open, with a retry that sends the values again
<ActionForm
  action={createBooking}
  partial={(answer) =>
    answer.error?.code === "series_conflict"
      ? { message: "Some dates are taken.", retry: { label: "Book the free ones", input: { skipConflicts: true } } }
      : undefined
  }
/>`

export const fieldCodesCode = `// 422 { errors: [{ field: "amount", code: "exceeds_refundable", params: { max: 40 } },
//                 { field: "reason", code: "min_length", params: { min: 10 } }] }
{
  "errors": { "codes": { "min_length": "{field} needs at least {min} characters." } },
  "resources": {
    "orders": {
      "errors": { "amount": { "exceeds_refundable": "{field} can be at most {max, number} €." } }
    }
  }
}

// Values the server doesn't send come from the screen
errors.fieldTexts(error, locale, label, {
  resource: "bookings",
  values: (path, code) => (path === "duration" && code === "too_long" ? { max: settings.maxDuration } : undefined),
})`

export const formWordsCode = `export const invites = defineResource("invites", {
  // …
  submit: { create: "Send invite", update: "Save changes" },
  messages: { created: (row) => words.sent({ email: row.email }) }, // "Invite sent to ana@example.com."
})`

export const conflictAlertCode = `import { ConflictMode } from "@eskais/app-sdk"
import { useEditConflict } from "@eskais/app-sdk/react"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"

// "This product was changed by someone else." with Reload and Save anyway, instead of the merge dialog
export const products = defineResource("products", {
  // …
  concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true },
})

// A single-field write: a status select, a toggle
const conflict = useEditConflict(tickets, ticket.id)
await conflict.save({ status: ticketStatus.values.solved }) // held as conflict.conflict when someone saved first
<ResourceConflictAlert resource={tickets} conflict={conflict} saveAnyway />

// Settings kept as one record with a version: NavSettings shows the same alert
export const storeSettings = defineSettings({ id: "store", label: "Store", fields, defaults, storage, version: "version" })`
