import { defineErrors, ErrorReason, Feedback } from "@eskais/app-sdk"

export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast },
})
