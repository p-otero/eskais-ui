import { ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { serviceError, toServiceError, type ServiceError } from "../core/errors.ts"
import { rowErrorsOf, type RowFieldError } from "../forms/field-path.ts"
import type { ImportPreview, ImportRow, ImportSummary } from "./import.ts"

/** What saving a row would do, as a server's dry run reports it per row. */
export const ImportRowAction = { create: "create", update: "update" } as const
export type ImportRowAction = (typeof ImportRowAction)[keyof typeof ImportRowAction]

/** What a server's dry run found: each issue by the row's index in the rows sent, and what saving would do. */
export type ServerImportCheck = {
  issues: readonly RowFieldError[]
  created?: number
  updated?: number
  /** Each row's outcome by its index in the rows sent; a preview's "New" or "Update" column. */
  actions?: readonly { index: number; action: ImportRowAction }[]
}

/**
 * A server that validates the whole file before saving it, then saves every row or none: `POST /import?dryRun=true`,
 * then `dryRun=false`.
 */
export type ServerImport<T> = {
  /** Validates without saving. */
  check(rows: Partial<T>[], context: CallContext): Promise<ServerImportCheck>
  /** Saves every row or none. Field errors that name a row (`rows[2].sku`) become that row's failure. */
  commit(rows: Partial<T>[], context: CallContext): Promise<{ created: number; updated: number }>
  /** Where the field errors name a row: `rows` (default) reads `rows[2].sku` and `rows.2.sku`. */
  collection?: string
}

/** The preview after the server's check: its issues joined to the rows they name, and what saving would do. */
export type ImportDryRun<T> = ImportPreview<T> & { created?: number; updated?: number }

export async function dryRunOnServer<T>(
  server: ServerImport<T>,
  preview: ImportPreview<T>,
  context: CallContext,
): Promise<ImportDryRun<T>> {
  const sent = preview.valid
  const found = await server.check(
    sent.map((row) => row.values),
    context,
  )
  const byRow = new Map<ImportRow<T>, ImportRow<T>>()
  for (const { index, action } of found.actions ?? []) {
    const row = sent[index]
    if (row !== undefined) byRow.set(row, { ...(byRow.get(row) ?? row), action })
  }
  for (const issue of found.issues) {
    const row = sent[issue.index]
    if (row === undefined) continue
    const current = byRow.get(row) ?? row
    byRow.set(row, { ...current, issues: [...current.issues, { field: issue.field, message: issue.message }] })
  }
  const rows = preview.rows.map((row) => byRow.get(row) ?? row)
  return {
    rows,
    valid: rows.filter((row) => row.issues.length === 0),
    invalid: rows.filter((row) => row.issues.length > 0),
    ...(found.created === undefined ? {} : { created: found.created }),
    ...(found.updated === undefined ? {} : { updated: found.updated }),
  }
}

function rowFailure(failure: ServiceError, errors: readonly RowFieldError[]): ServiceError {
  const message = errors.map((error) => (error.field === "" ? error.message : `${error.field}: ${error.message}`))
  return serviceError(ServiceErrorKind.validation, message.join("; "), {
    fields: errors.map((error) => ({ path: error.field, message: error.message })),
    cause: failure,
  })
}

export async function commitOnServer<T>(
  server: ServerImport<T>,
  rows: readonly ImportRow<T>[],
  { onProgress, ...context }: CallContext & { onProgress?: ((done: number, total: number) => void) | undefined },
): Promise<Omit<ImportSummary, "leftOut">> {
  onProgress?.(0, rows.length)
  try {
    const saved = await server.commit(
      rows.map((row) => row.values),
      context,
    )
    onProgress?.(rows.length, rows.length)
    return { total: rows.length, ...saved, failed: [], cancelled: false }
  } catch (error) {
    const failure = toServiceError(error)
    if (failure.kind === ServiceErrorKind.aborted)
      return { total: rows.length, created: 0, updated: 0, failed: [], cancelled: true }
    const named = rowErrorsOf(failure.fields, server.collection ?? "rows")
    const failed =
      named.length === 0
        ? rows.map((row) => ({ line: row.line, error: failure }))
        : [...Map.groupBy(named, (entry) => entry.index)].flatMap(([index, errors]) => {
            const row = rows[index]
            return row === undefined ? [] : [{ line: row.line, error: rowFailure(failure, errors) }]
          })
    return { total: rows.length, created: 0, updated: 0, failed, cancelled: false }
  }
}
