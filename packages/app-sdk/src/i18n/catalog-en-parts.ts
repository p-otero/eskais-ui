import { errorsEn } from "./catalog-en-errors.ts"
import { actionRefusalsEn } from "./catalog-en-refusals.ts"
import { icuEnglish } from "./icu-english.ts"

/** Parts of `catalogEn` that primitives word on their own, so wording one needs no more of the catalog. */
export { appearanceScreenEn } from "./catalog-en-appearance.ts"
export { editConflictEn } from "./catalog-en-features.ts"
export { fieldsEn } from "./catalog-en-fields.ts"
export { actorsEn, governanceEn } from "./catalog-en-governance.ts"
export { hiddenEn } from "./catalog-en-history.ts"
export { notificationsScreenEn } from "./catalog-en-notifications.ts"
export { paletteEn } from "./catalog-en-palette.ts"
export { actionRefusalsEn, handlerEn, refusalsEn, requestTenantEn, resourceRefusalsEn } from "./catalog-en-refusals.ts"
export { tenantEn } from "./catalog-en-tenant.ts"
export { viewSharingEn } from "./catalog-en-views.ts"

export const actionNotOfferedEn = "This action doesn't apply to this record"
export const whoUnknownEn = "Still checking who's signed in"
export const whoFailedEn = "Couldn't check who's signed in"
export const checkFailedEn = "This couldn't be checked"
export const notAllowedEn = "You don't have permission"
export const noDraftEn = "There's no draft to restore."
export const goToEn = "Go to"
export const actionsEn = "Actions"

export const refusalEn = {
  unavailable: "{action} isn't available: {reason}.",
  refused: "{action} was refused.",
  refusedBecause: "{action} was refused: {reason}.",
}

export const issuesEn = /* @__PURE__ */ icuEnglish({
  required: "This field is required.",
  minLength: "Use at least {min} {min, plural, one {character} other {characters}}.",
  maxLength: "Use at most {max} {max, plural, one {character} other {characters}}.",
  minItems: "Choose at least {min}.",
  maxItems: "Choose at most {max}.",
  min: "Enter {min} or more.",
  max: "Enter {max} or less.",
  multipleOf: "Enter a multiple of {multipleOf}.",
  decimals: "{max, plural, =0 {Enter a whole number.} one {Use at most # decimal.} other {Use at most # decimals.}}",
  email: "Enter a valid email address.",
  url: "Enter a valid URL.",
  pattern: "Use the expected format.",
  invalid: "Enter a valid value.",
  mismatch: "The two values don't match.",
  currency: "Its currency isn't known: {field} is missing.",
})

/** An amount whose currency the record doesn't say. */
export const amountsEn = {
  currencyUnknown: "unknown currency",
  unknownCurrency: "{amount}, unknown currency",
  unknownMinorUnits: "{amount} in minor units, unknown currency",
}

export const workEn = /* @__PURE__ */ icuEnglish({
  pollTimedOut: "It's taking longer than expected. Check again in a moment.",
  liveReconnecting: "Live updates are paused. Reconnecting…",
  jobs: "Background jobs",
  jobsRunning: "Background jobs, {count} running",
  noJobs: "No background jobs",
  jobStates: {
    queued: "Queued",
    running: "Running",
    done: "Done",
    failed: "Failed",
    cancelled: "Cancelled",
  },
  jobProgress: "{done} of {total}",
  cancelJob: "Cancel {label}",
  dismissJob: "Dismiss {label}",
  download: "Download {label}",
  jobDone: "{label} finished",
  jobFailed: "{label} failed",
  cantCancel: "This job can't be cancelled",
  availableIn: "Available again in {seconds} {seconds, plural, one {second} other {seconds}}",
})

export const languageEn = {
  label: "Language",
  unsupported: "This app has no {code} translation.",
  onServer: "On the server, each request decides its language; switch it in the browser.",
}

export const settingsScreenEn = {
  title: "Settings",
  saved: "Settings saved",
  reset: "Restore defaults",
  changed: "These settings were changed by someone else.",
}

export { errorsEn }

/** The part of `catalogEn` that running an action and telling how it went word: `actionLabelsOf`. */
export const actionEn = {
  confirm: "Confirm",
  save: "Save",
  ok: "OK",
  cancel: "Cancel",
  undo: "Undo",
  done: "Done",
  retry: "Try again",
  failed: "Something went wrong",
  reverted: "The change was undone.",
  bulkResult: "{succeeded} done, {failed} failed",
  retryFailed: "Retry failed ({count})",
  notAllowed: notAllowedEn,
  actionNotOffered: actionNotOfferedEn,
  whoUnknown: whoUnknownEn,
  whoFailed: whoFailedEn,
  checkFailed: checkFailedEn,
  refusal: refusalEn,
  errors: errorsEn,
  refusals: actionRefusalsEn,
}
