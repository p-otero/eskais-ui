import { icuEnglish } from "./icu-english.ts"

export const flowEn = /* @__PURE__ */ icuEnglish({
  progress: "Step {step, number} of {total, number}",
  finish: "Finish",
  restart: "Start over",
  resumed: "You're continuing what you started on {date, date, medium}.",
  firstStep: "this is the first step",
  lastStep: "this is the last step",
  busy: "a step is being checked",
  unknownStep: "there is no step {step}",
  skippedStep: "the step {step} doesn't apply",
  refused: "this step can't go on",
  completed: "the flow is already finished",
})

export const consentEn = {
  accept: "I accept the <link>{document}</link>",
  required: "Accept the {document} to continue.",
  version: "Version {version}",
}

export const uploadEn = /* @__PURE__ */ icuEnglish({
  tool: "{label} uploads",
  waiting: "Waiting",
  uploading: "Uploading {name}",
  done: "{name} uploaded",
  cancelled: "Cancelled",
  cancel: "Cancel uploading {name}",
  retry: "Retry {name}",
  remove: "Remove {name}",
  busy: "Wait for the files to finish uploading.",
  issues: {
    type: "{name} isn't a type of file this takes.",
    size: "{name} is larger than {max}.",
    count: "{name} wasn't added: up to {max} {max, plural, one {file} other {files}}.",
    invalid: "{name} can't be added.",
  },
})

export const scheduleEn = /* @__PURE__ */ icuEnglish({
  previousDay: "Previous day",
  nextDay: "Next day",
  time: "Time",
  free: "{inColumn, select, yes {{column}, } other {}}{start} to {end}, free",
  unavailable: "{inColumn, select, yes {{column}, } other {}}{start} to {end}, unavailable",
  booking: "{title}, {inColumn, select, yes {{column}, } other {}}{start} to {end}",
})

export const workflowEn = {
  to: "Move to {state}",
  change: "Change status",
  notFrom: "{transition} needs {from}, and this is {state}.",
  same: "It's already {state}.",
  final: "{state} is a final status.",
  noPath: "It can't go from {state} to {to}.",
  unknown: "There's no status {state}.",
}

export const assigneeEn = {
  me: "Me",
  unassigned: "Unassigned",
  assignToMe: "Assign to me",
  assigned: "Assigned to you",
  alreadyYours: "It's already assigned to you.",
  signedOut: "Only a signed-in user can take it.",
}

export const sessionEn = {
  idleTitle: "Are you still there?",
  idleCountdown: "You'll be signed out in {time}.",
  staySignedIn: "Stay signed in",
  signOut: "Sign out",
  signIn: "Sign in",
  email: "Email",
  password: "Password",
  emailRequired: "Enter your email.",
  passwordRequired: "Enter your password.",
  unknownAccount: "No account with this email.",
  wrongCredentials: "The email or password isn't right.",
}

export const editConflictEn = {
  title: "{title} changed while you were editing",
  description: "Someone saved a newer version. Choose what to keep in each field that differs.",
  field: "Field",
  yours: "Yours",
  theirs: "Theirs",
  original: "Original",
  keepMine: "Keep mine",
  takeTheirs: "Take theirs",
  merge: "Save merged",
  choice: "Keep for {field}",
  changed: "This {one} was changed by someone else.",
  changedDescription: "Reload to see the latest version. Your changes here will be lost.",
  reload: "Reload",
  saveAnyway: "Save anyway",
  noRecord: "There's no record to save.",
  noConflict: "There's no conflict to settle.",
  saving: "It's saving.",
  noField: 'No field named "{field}" differs.',
  noSide: 'The side is "{mine}" or "{theirs}", not "{side}".',
}
