import { ErrorReason } from "../core/constants.ts"
import type { AppError, Errors, FieldLabel, FieldTextOptions } from "../errors/define-errors.ts"
import type { Locale, Text } from "../i18n/locale.ts"

export type FormErrorTexts = {
  /** Each field error worded by its code, by its form path. */
  fields: Record<string, string>
  /** What isn't on a field: `undefined` for a validation failure whose fields say it all. */
  root: string | undefined
}

export type FormErrorTextOptions = FieldTextOptions & {
  locale?: Locale | undefined
  label?: FieldLabel | undefined
  /** The `DataLayer`'s `labels.errors`, for a reason the locale doesn't word. */
  fallback?: Readonly<Record<ErrorReason, string>> | undefined
}

/** A write's failure as a form shows it: each field error on its field, the rest as one sentence. */
export function formErrorTexts(error: AppError, errors: Errors, options: FormErrorTextOptions = {}): FormErrorTexts {
  const { locale, label, fallback, ...wording } = options
  const fields = errors.fieldTexts(error, locale, label, wording)
  const onFields = Object.keys(fields).length > 0
  const coded = errors.codeText(error.code, locale)
  const root =
    onFields && error.reason === ErrorReason.validation && coded === undefined
      ? undefined
      : errors.text(error, locale, fallback)
  return { fields, root }
}

/** What a form's submit came to: `done`, `partial` (it stays open with a message) or `failed` (errors on its fields). */
export const FormOutcome = { done: "done", partial: "partial", failed: "failed" } as const
export type FormOutcome = (typeof FormOutcome)[keyof typeof FormOutcome]

/** Retried with the form's values and `input` over them: `{ skipConflicts: true }`. */
export type ActionFormRetry = { label: Text; input: Readonly<Record<string, unknown>> }

/** An answer that isn't done: the form stays open with `message`, and `retry` when it can go on. */
export type PartialAnswer = { message: Text; retry?: ActionFormRetry }

export type ActionAnswer<R> = { result: R; error?: undefined } | { result?: undefined; error: AppError }
