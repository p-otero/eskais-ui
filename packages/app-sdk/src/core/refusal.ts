import { deniedDecision, type DeniedDecision } from "./decision.ts"
import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import type { Locale } from "../i18n/define-locale.ts"

const english = { refusals: refusalsEn }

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
): DeniedDecision {
  const reason = ownText(english, "refusals.unknown", { kind: subject, name }, locale)
  if (known.length === 0) return deniedDecision(reason)
  return deniedDecision(ownText(english, "refusals.choices", { reason, choices: known.join(", ") }, locale))
}
