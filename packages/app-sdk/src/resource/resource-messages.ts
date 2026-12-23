import type { EditConflict } from "../concurrency/concurrency.ts"
import { ErrorReason, FormStage } from "../core/constants.ts"
import type { Errors } from "../errors/define-errors.ts"
import type { Locale, Text } from "../i18n/locale.ts"
import type { ResourceSentences } from "./define-options.ts"
import type { Resource } from "./resource-types.ts"

/** The message a save at `stage` has, if the resource gave one. */
export function savedMessage<T>(
  messages: ResourceSentences<T> | undefined,
  stage: FormStage,
  row: T,
): Text | undefined {
  return stage === FormStage.create ? messages?.created?.(row) : messages?.saved?.(row)
}

/** What words a conflict: the `DataLayer`'s errors, language and catalog. */
export type ConflictWords = {
  errors: Pick<Errors, "text" | "classify">
  locale: Locale
  labels: { errors: Readonly<Record<ErrorReason, string>> }
}

/**
 * A conflict's sentence, from the most specific: the resource's `messages.conflict`, the app's words for the error or the
 * backend's (`serverMessage`), then `fallback`, the catalog's "Someone saved a newer version…" by default.
 */
export function conflictText<T, Id, F>(
  resource: Resource<T, Id, F>,
  conflict: EditConflict<T>,
  { errors, locale, labels }: ConflictWords,
  fallback: string = labels.errors[ErrorReason.editConflict],
): string {
  return (
    resource.conflictMessage(conflict.base ?? conflict.current, conflict.current) ??
    errors.text(errors.classify(conflict), locale, { ...labels.errors, [ErrorReason.editConflict]: fallback })
  )
}
