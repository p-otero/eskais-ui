import { RefusalKind } from "./constants.ts"
import { isRecord, isString } from "./guards.ts"
import type { DataLabels } from "./data-labels.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/define-locale.ts"

export type Refusal = { allowed: false; reason: string }

export type Allowed = true | Refusal

export function isRefusal(value: unknown): value is Refusal {
  return isRecord(value) && value.allowed === false && isString(value.reason)
}

export function refuse(reason: string): Refusal {
  return { allowed: false, reason }
}

/** Why it's refused, or `undefined` when it's allowed: a disabled button's tooltip. */
export function refusalReason(answer: Allowed): string | undefined {
  return answer === true ? undefined : answer.reason
}

/** What a name that isn't there would be: `refuseUnknown(RefusalSubject.page, "billing")`. */
export const RefusalSubject = {
  page: "page",
  navGroup: "navGroup",
  shortcut: "shortcut",
  metric: "metric",
  filter: "filter",
  scope: "scope",
  view: "view",
  column: "column",
  sortableColumn: "sortableColumn",
  editableColumn: "editableColumn",
  format: "format",
  relation: "relation",
  record: "record",
  file: "file",
  notification: "notification",
  jobRun: "jobRun",
} as const
export type RefusalSubject = (typeof RefusalSubject)[keyof typeof RefusalSubject]

/** Refuses a name or an id nothing answers to, with the few that do: "no column named "x"; there are: To do, Done". */
export function refuseUnknown(
  subject: RefusalSubject,
  name: string,
  locale?: Locale,
  known: readonly string[] = [],
): Refusal {
  const reason = packageText("refusals.unknown", { kind: subject, name }, locale)
  if (known.length === 0) return refuse(reason)
  return refuse(packageText("refusals.choices", { reason, choices: known.join(", ") }, locale))
}

/** `true` and `undefined` allow, a `Refusal` keeps its reason, and `false` refuses with `fallback`. */
export function toAllowed(answer: boolean | Refusal | undefined, fallback: string): Allowed {
  if (answer === undefined || answer === true) return true
  if (answer === false) return refuse(fallback)
  return answer
}

export function firstRefusal(...answers: Allowed[]): Allowed {
  return answers.find((answer): answer is Refusal => answer !== true) ?? true
}

const sentenceEnd = /[.!?…]\s*$/

export function clause(reason: string) {
  return reason.trim().replace(sentenceEnd, "")
}

/** What a refusal says without its sentence, for an agent or code to read without parsing the message. */
export type ActionRefusalDetail = {
  readonly action: string
  readonly code: RefusalKind
  /** Why, without the full stop: the permission rule's reason or the state that doesn't offer it. */
  readonly reason: string | undefined
}

/** How a refusal is worded: `DataLabels["refusal"]`. */
export type RefusalWording = DataLabels["refusal"]

/**
 * Thrown when an action called from code or by an agent doesn't run. Its message ends with the `[refused:action]` or
 * `[unavailable:action]` tag that Eskais UI's `parseActionRefusal` reads; `refusal` holds the same in fields.
 */
export class AppActionRefusedError extends Error {
  override name = "ActionRefusedError"
  readonly action: string
  readonly kind: RefusalKind
  /** The sentence without the tag, in the app's language. */
  readonly text: string
  readonly reason: string | undefined

  constructor(action: string, kind: RefusalKind, text: string, reason?: string) {
    super(`${text} [${kind}:${action}]`)
    this.action = action
    this.kind = kind
    this.text = text
    this.reason = reason
  }

  get refusal(): ActionRefusalDetail {
    return { action: this.action, code: this.kind, reason: this.reason }
  }

  toJSON(): ActionRefusalDetail & { message: string } {
    return { ...this.refusal, message: this.message }
  }
}

const packageWording: RefusalWording = {
  unavailable: (action, reason) => packageText("refusal.unavailable", { action, reason }),
  refused: (action) => packageText("refusal.refused", { action }),
  refusedBecause: (action, reason) => packageText("refusal.refusedBecause", { action, reason }),
}

/** `wording` defaults to the package's catalog in the app's language; pass `labels.refusal` to follow a layer's labels. */
export function unavailableError(action: string, why: string, wording: RefusalWording = packageWording) {
  const reason = clause(why)
  return new AppActionRefusedError(action, RefusalKind.unavailable, wording.unavailable(action, reason), reason)
}

export function refusedError(action: string, why?: string, wording: RefusalWording = packageWording) {
  if (why === undefined) return new AppActionRefusedError(action, RefusalKind.refused, wording.refused(action))
  const reason = clause(why)
  return new AppActionRefusedError(action, RefusalKind.refused, wording.refusedBecause(action, reason), reason)
}

export function failedError(action: string, why: string, cause?: unknown) {
  return new Error(`${action} failed: ${clause(why)}.`, { cause })
}
