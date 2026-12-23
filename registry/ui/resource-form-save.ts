import { isEditConflict, ServiceErrorKind, type ResolvedField, type ServiceError } from "@eskais/app-sdk"
import { toServiceError } from "@eskais/app-sdk/blocks"
import { type EditConflict } from "@eskais/app-sdk"

import { FormServerError } from "@/components/ui/form"

type ServerWords = {
  failed: string
  code: (failure: ServiceError) => string | undefined
  fields: (failure: ServiceError) => Record<string, string>
}

function serverError(error: unknown, words: ServerWords) {
  const failure = toServiceError(error)
  const coded = words.code(failure)
  if (failure.kind === ServiceErrorKind.conflict) return new FormServerError(coded ?? words.failed)
  return new FormServerError(coded ?? failure.message, words.fields(failure))
}

/** `onFailure` words a failure of its own (a series' taken dates) before the defaults do; `undefined` passes. */
async function save<T>(
  write: () => Promise<T>,
  words: ServerWords,
  onEditConflict?: (error: EditConflict<T>) => FormServerError,
  onFailure?: (error: unknown) => FormServerError | undefined,
): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (onEditConflict && isEditConflict<T>(error)) throw onEditConflict(error)
    throw onFailure?.(error) ?? serverError(error, words)
  }
}

function fieldLabel(fields: readonly Pick<ResolvedField<unknown>, "key" | "label" | "fields">[], path: string) {
  const [key = "", index, child] = path.split(".")
  const field = fields.find((entry) => entry.key === key)
  const inner = index !== undefined && /^\d+$/u.test(index) ? child : index
  if (inner === undefined) return field?.label
  return field?.fields?.find((entry) => entry.key === inner)?.label ?? field?.label
}

export { fieldLabel, save, serverError }
export type { ServerWords }
