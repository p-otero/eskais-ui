import { defineErrors, ErrorReason, Feedback } from "@eskais/app-sdk"

/**
 * How the shop treats a failed call: someone else's change is a dialog, every write says when it worked, and lists
 * retry a dropped connection on their own. Each reason's words come from the catalog's `errors.<reason>`.
 */
export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast },
})
