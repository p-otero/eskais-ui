import { defineErrors, ErrorReason, Feedback } from "@eskais/app-sdk"

import { account } from "./account"

export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { feedback: Feedback.dialog } },
  mutations: { success: Feedback.toast },
  reauthenticate: account.reauthenticate,
})
