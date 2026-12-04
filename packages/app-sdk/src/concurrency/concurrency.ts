import { ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import { ServiceFailure, type ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"

/**
 * How a resource tells one saved version of a record from the next: `version: (row) => row.updatedAt`, a version
 * number or an ETag. Updates and deletes send it (`If-Match`, or a version field), and a newer record on the server
 * fails them with an `EditConflict`.
 */
export type ConcurrencyOptions<T> = { version: (row: T) => Version | undefined }

/** Which side a field of a settled conflict keeps. */
export const ConflictChoice = { mine: "mine", theirs: "theirs" } as const
export type ConflictChoice = (typeof ConflictChoice)[keyof typeof ConflictChoice]

/** Who changed a field since the version the edit started from. */
export const ConflictChange = { mine: "mine", theirs: "theirs", both: "both" } as const
export type ConflictChange = (typeof ConflictChange)[keyof typeof ConflictChange]

/** The three records of an edit conflict: the server's now, the one the edit started from, and the edit. */
export type ConflictRecords<T> = {
  /** The record as the server has it now. */
  current: T
  /** The record the edit started from, when it was known. */
  base: T | undefined
  /** What the edit sent. */
  mine: Partial<T>
}

/** One field the edit and the server's record disagree on. */
export type ConflictField = {
  key: string
  base: unknown
  mine: unknown
  theirs: unknown
  changed: ConflictChange
}

/**
 * A versioned update or delete that found a newer record on the server: someone else saved first. It carries the
 * server's record (`current`), the one the edit started from (`base`) and the edit (`mine`).
 */
export class EditConflict<T = unknown> extends ServiceFailure implements ConflictRecords<T> {
  override name = "EditConflict"
  readonly current: T
  readonly base: T | undefined
  readonly mine: Partial<T>

  constructor(error: ServiceError, records: ConflictRecords<T>) {
    super({ ...error, kind: ServiceErrorKind.conflict, reason: ErrorReason.editConflict, current: records.current })
    this.current = records.current
    this.base = records.base
    this.mine = records.mine
  }
}

/** Whether a write failed with an `EditConflict`; `T` is the row type of the resource that wrote. */
export function isEditConflict<T = unknown>(value: unknown): value is EditConflict<T> {
  return value instanceof EditConflict
}

/**
 * Whether a failed write is an edit conflict rather than another conflict: the error says so
 * (`ErrorReason.editConflict`, also through `defineErrors({ codes })`), or a write that sent its version got a 412
 * or a conflict that carries the server's record. A 409 without either (a taken slug, a business rule) stays an
 * ordinary `conflict`.
 */
export function isEditConflictError(error: ServiceError, versioned: boolean): boolean {
  if (error.reason === ErrorReason.editConflict) return true
  if (!versioned || error.kind !== ServiceErrorKind.conflict) return false
  return error.status === 412 || error.current !== undefined
}

function same(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if ((left === undefined || left === null) && (right === undefined || right === null)) return true
  if (Array.isArray(left) && Array.isArray(right)) {
    const others: readonly unknown[] = right
    return left.length === others.length && left.every((entry: unknown, index) => same(entry, others[index]))
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)])
    return [...keys].every((key) => same(left[key], right[key]))
  }
  return false
}

const fieldOf = (row: unknown, key: string): unknown => (isRecord(row) ? row[key] : undefined)

/**
 * The fields the edit and the server's record disagree on, among those the edit sent: who changed each one since
 * `base` (both, when it's unknown). Fields only the server changed, and that the edit didn't send, aren't listed:
 * keeping the edit doesn't touch them.
 */
export function conflictFields<T>(records: ConflictRecords<T>, keys?: readonly string[]): ConflictField[] {
  const sent = Object.keys(isRecord(records.mine) ? records.mine : {})
  const wanted = keys === undefined ? sent : sent.filter((key) => keys.includes(key))
  return wanted.flatMap((key) => {
    const mine = fieldOf(records.mine, key)
    const theirs = fieldOf(records.current, key)
    if (same(mine, theirs)) return []
    const base = fieldOf(records.base, key)
    const known = records.base !== undefined
    const changed =
      known && same(mine, base)
        ? ConflictChange.theirs
        : known && same(theirs, base)
          ? ConflictChange.mine
          : ConflictChange.both
    return [{ key, base, mine, theirs, changed }]
  })
}

/** Each field's side when nobody chose: the side that changed it, and the edit's when both did. */
export function defaultChoices(fields: readonly ConflictField[]): Record<string, ConflictChoice> {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      field.changed === ConflictChange.theirs ? ConflictChoice.theirs : ConflictChoice.mine,
    ]),
  )
}

/**
 * What to save after settling a conflict field by field: the edit, with the server's value in every field whose
 * choice is `theirs`. Fields without a choice take their default.
 */
export function mergeConflict<T>(
  records: ConflictRecords<T>,
  choices: Readonly<Record<string, ConflictChoice>> = {},
): Partial<T> {
  const fields = conflictFields(records)
  const chosen = { ...defaultChoices(fields), ...choices }
  const theirs = fields.filter((field) => chosen[field.key] === ConflictChoice.theirs)
  return Object.assign({}, records.mine, Object.fromEntries(theirs.map((field) => [field.key, field.theirs])))
}
