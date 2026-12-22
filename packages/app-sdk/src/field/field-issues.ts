import { isString } from "../core/guards.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import type { MessageValues } from "../i18n/define-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import type { StandardIssue } from "../resource/standard-schema.ts"

const english = { issues: issuesEn }

export type Path = readonly PropertyKey[]
export type Issue = StandardIssue & { readonly code: string; readonly validator: true }

/** An issue's message in the app's language, from the catalog's `issues`. */
export const say = (key: string, values?: MessageValues): string => ownText(english, `issues.${key}`, values)

/** What a required field without a value says. */
export const requiredText = (locale: Locale | undefined): string =>
  ownText(english, "issues.required", undefined, locale)

// Spec: the codes and parameters are Zod's, which a form reads to word an issue in its own `messages`; `validator` says
// the sentence is the engine's, so the app's own for that code goes before it.
export const issue = (path: Path, code: string, message: string, extra: Record<string, unknown> = {}): Issue => ({
  ...extra,
  validator: true,
  path,
  code,
  message,
})
export const invalid = (path: Path): Issue[] => [issue(path, "invalid", say("invalid"))]
export const missing = (path: Path): Issue[] => [issue(path, "required", say("required"))]
export const badFormat = (path: Path, format: string, key: string): Issue[] => [
  issue(path, "invalid_format", say(key), { format }),
]

/** The value when `shape` matches it whole. */
export const shaped =
  (shape: RegExp) =>
  (value: unknown): string | undefined =>
    isString(value) && shape.test(value) ? value : undefined
