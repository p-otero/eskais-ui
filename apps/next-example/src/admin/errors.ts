import { defineErrors, ErrorReason, FeedbackPlace } from "@eskais/app-sdk"

import { account } from "./account"

export const errors = defineErrors({
  reasons: { [ErrorReason.conflict]: { place: FeedbackPlace.dialog } },
  reauthenticate: account.reauthenticate,
})
