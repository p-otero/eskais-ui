import { isRecord } from "../core/guards.ts"
import { ownText } from "../i18n/current-locale.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import { isMessageRef, resolveText, type Locale, type MessageRef } from "../i18n/locale.ts"
import { issuePath, type StandardIssue, type StandardSchema } from "../resource/standard-schema.ts"
import { valueAt } from "../services/memory-query.ts"
import type { Session } from "../session/session.ts"

const english = { issues: issuesEn }

type Values = Readonly<Record<string, unknown>>

/**
 * A field's own rule over the whole form: an error message (`msg(…)` is worded in the app's language), or `undefined`
 * when the value passes. It runs on submit and when the field loses focus.
 */
export type FieldCheck = (value: unknown, values: Values) => string | MessageRef | undefined

/** What a form needs of a field to check it and send it. */
export type CheckedField = {
  key: string
  validate?: FieldCheck | undefined
  transient?: boolean | undefined
  /** A method, so a resolved field's `hidden` over its row type fits. */
  hidden?(values: Values, context?: { row: unknown; values: Values; session: Session | undefined }): boolean
}

/** The record a form edits (`undefined` in a create) and the session, for the fields' `hidden`. */
export type FieldCheckContext = { row?: unknown; session?: Session | undefined }

/** `FieldCheckContext` with what the whole form checks, whose own rules a field shows as it's left. */
export type FieldLeftContext = FieldCheckContext & { schema?: StandardSchema | undefined }

function isShown(field: CheckedField, values: Values, context: FieldCheckContext) {
  return field.hidden === undefined || !field.hidden(values, { row: context.row, values, session: context.session })
}

/** One field's check, worded in `locale` (the app's by default); a field `hidden` for `context` passes. */
export function checkField(
  field: CheckedField,
  values: unknown,
  locale?: Locale,
  context: FieldCheckContext = {},
): string | undefined {
  const all: Values = isRecord(values) ? values : {}
  if (!field.validate || !isShown(field, all, context)) return undefined
  const found = field.validate(valueAt(all, field.key), all)
  if (found === undefined || found === "") return undefined
  if (!isMessageRef(found)) return found
  return found.source === undefined ? ownText(english, found.key, found.values, locale) : resolveText(found, locale)
}

/**
 * What a field says as it's left: its own check, else what the app's rules over the form (`check`) say of it. What is
 * still missing or half written waits for the submit, and so does a schema that answers later.
 */
export function leftFieldProblem(
  field: CheckedField,
  values: unknown,
  locale: Locale | undefined,
  { schema, ...context }: FieldLeftContext,
): string | undefined {
  return checkField(field, values, locale, context) ?? (schema && ruleProblems(schema, values)[field.key])
}

/** Every shown field's check that fails, by key. */
export function checkFields(
  fields: readonly CheckedField[],
  values: unknown,
  locale?: Locale,
  context: FieldCheckContext = {},
): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const field of fields) {
    const message = checkField(field, values, locale, context)
    if (message !== undefined) errors[field.key] = message
  }
  return errors
}

// Spec: Zod's code for a rule of the app's own, which a form tells from a missing or a malformed value.
const ruleCode = "custom"

/** The issue of a rule the app wrote (`validate`, `check`) at `path`. */
export function ruleIssue(path: readonly PropertyKey[], message: string): StandardIssue {
  const issue = { code: ruleCode, path, message }
  return issue
}

function ruleProblems(schema: StandardSchema, values: unknown): Record<string, string> {
  const result = schema["~standard"].validate(values)
  if (result instanceof Promise) return {}
  const own = (result.issues ?? []).filter((issue) => "code" in issue && issue.code === ruleCode)
  return Object.fromEntries(own.map((issue) => [issuePath(issue), issue.message]))
}

function transientKeys(fields: readonly CheckedField[]): string[] {
  return fields.filter((field) => field.transient === true).map((field) => field.key)
}

/** `values` without the fields that are only in the form: what is sent. */
export function withoutTransient(fields: readonly CheckedField[], values: unknown): Record<string, unknown> {
  const dropped = new Set(transientKeys(fields))
  return Object.fromEntries(Object.entries(isRecord(values) ? values : {}).filter(([key]) => !dropped.has(key)))
}

/** `schema` as one that takes a form's transient fields too, for a rule over them: a repeated password. */
export function readingTransient<Input, Output>(schema: StandardSchema<Input, Output>): StandardSchema<Input, Output> {
  const standard = { ...schema["~standard"], readsTransient: true }
  return { "~standard": standard }
}

const readsTransient = ({ "~standard": standard }: { readonly "~standard": object }) =>
  "readsTransient" in standard && standard.readsTransient === true

/**
 * `schema` checking a form's values without its transient fields, which the schema doesn't know, unless it's one that
 * reads them.
 */
export function withoutTransientSchema<Input, Output>(
  schema: StandardSchema<Input, Output>,
  fields: readonly CheckedField[],
): StandardSchema<Input, Output> {
  if (transientKeys(fields).length === 0 || readsTransient(schema)) return schema
  return {
    "~standard": {
      ...schema["~standard"],
      validate: (value) => schema["~standard"].validate(isRecord(value) ? withoutTransient(fields, value) : value),
    },
  }
}
