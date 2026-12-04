import { defineErrors, ErrorReason, Feedback } from "@eskais/app-sdk"

/**
 * How the backoffice treats a failed call: someone else's change to an order is a dialog that offers to try again,
 * and every write says when it worked. Lists retry a dropped connection on their own; writes only when declared.
 */
export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast },
})
