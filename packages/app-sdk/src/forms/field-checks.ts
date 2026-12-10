import { isRecord } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import { isMessageRef, msg, type Locale, type MessageRef } from "../i18n/locale.ts"
import type { StandardSchema } from "../resource/schema.ts"
import { valueAt } from "../services/memory-query.ts"
import type { Session } from "../session/session.ts"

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

/** Equal to the value at `path`: a repeated password. The catalog's `issues.mismatch` by default. */
export function matches(path: string, message?: string | MessageRef): FieldCheck {
  return (value, values) => (value === valueAt(values, path) ? undefined : (message ?? msg("issues.mismatch")))
}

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
  return isMessageRef(found) ? packageText(found.key, found.values, locale) : found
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

/** The keys of the fields that are only in the form. */
export function transientKeys(fields: readonly CheckedField[]): string[] {
  return fields.filter((field) => field.transient === true).map((field) => field.key)
}

/** `values` without the fields that are only in the form: what is sent. */
export function withoutTransient(fields: readonly CheckedField[], values: unknown): Record<string, unknown> {
  const dropped = new Set(transientKeys(fields))
  return Object.fromEntries(Object.entries(isRecord(values) ? values : {}).filter(([key]) => !dropped.has(key)))
}

/** `schema` checking a form's values without its transient fields, which the schema doesn't know. */
export function withoutTransientSchema<Input, Output>(
  schema: StandardSchema<Input, Output>,
  fields: readonly CheckedField[],
): StandardSchema<Input, Output> {
  if (transientKeys(fields).length === 0) return schema
  return {
    "~standard": {
      ...schema["~standard"],
      validate: (value) => schema["~standard"].validate(isRecord(value) ? withoutTransient(fields, value) : value),
    },
  }
}
