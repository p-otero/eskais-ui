export const actionFormCode = `import { ActionTargetKind, defineAction, msg } from "@eskais/app-sdk"
import { ActionForm, ActionFormDialog } from "@/components/ui/resource-action-form"

export const refundOrder = defineAction<Order, RefundInput, Refund>({
  id: "orders.refund",
  resource: orders,
  input: z.object({ amount: z.number().positive(), reason: z.string() }),
  run: (target, input, context) => refunds.create(rowOf(target).id, input, context),
  success: (result) => msg("orders.refunded", { amount: result.amount }),
})

// Inline: the sentence shows under it once it's done, and the defaults come back
<ActionForm action={refundOrder} target={{ kind: ActionTargetKind.row, row: order }} defaults={{ reason: "" }} />

// In a dialog: it closes and toasts once done, and stays open on errors or a partial answer
<ActionFormDialog action={refundOrder} target={{ kind: ActionTargetKind.row, row: order }} trigger="Refund" />

// An answer that isn't done keeps it open, with a retry that sends the values again
<ActionForm
  action={createBooking}
  partial={(answer) =>
    answer.error?.code === "series_conflict"
      ? { message: msg("bookings.someTaken"), retry: { label: msg("bookings.bookFree"), input: { skipConflicts: true } } }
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

export const formWordsCode = `{
  "resources": {
    "projects": {
      "submit": { "create": "Create project", "edit": "Save changes" },
      "success": { "create": "Project {title} created", "edit": "{title} saved" }
    }
  }
}

// Or in the definition, worded with {title} and the record's plain fields
defineResource<Invite>()({
  key: "invites",
  form: { submit: { create: "Send invite" }, success: { create: msg("invites.sent") } }, // "Invite sent to {email}."
})`

export const conflictAlertCode = `import { ConflictMode } from "@eskais/app-sdk"
import { useEditConflict } from "@eskais/app-sdk/react"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"

// "This product was changed by someone else." with Reload and Save anyway, instead of the merge dialog
export const products = defineResource<Product>()({
  key: "products",
  concurrency: { version: (row) => row.updatedAt, mode: ConflictMode.alert, saveAnyway: true },
})

// A single-field write: a status select, a toggle
const conflict = useEditConflict(tickets, ticket.id)
await conflict.save({ status: TicketStatus.solved }) // held as conflict.conflict when someone saved first
<ResourceConflictAlert resource={tickets} conflict={conflict} saveAnyway />

// Settings kept as one record with a version: NavSettings shows the same alert
export const storeSettings = defineSettings({ key: "store", schema, defaults, storage, version: "version" })`
