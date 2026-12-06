import { ErrorReason, ServiceErrorKind } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import { ServiceFailure, type ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"

/**
 * How a form shows a save over a newer version: `dialog` settles it field by field; `alert` says the record changed
 * and offers Reload, and Save anyway when allowed.
 */
export const ConflictMode = { dialog: "dialog", alert: "alert" } as const
export type ConflictMode = (typeof ConflictMode)[keyof typeof ConflictMode]

/**
 * Updates and deletes send `version(row)` (`If-Match`, or a version field); a newer server record fails them with an
 * `EditConflict`.
 */
export type ConcurrencyOptions<T> = {
  version: (row: T) => Version | undefined
  /** Default `ConflictMode.dialog`. */
  mode?: ConflictMode
  /** `ConflictMode.alert` also offers Save anyway, which sends the edit again over the newer version. */
  saveAnyway?: boolean
}

export const ConflictChoice = { mine: "mine", theirs: "theirs" } as const
export type ConflictChoice = (typeof ConflictChoice)[keyof typeof ConflictChoice]

/** Who changed a field since `base`. */
export const ConflictChange = { mine: "mine", theirs: "theirs", both: "both" } as const
export type ConflictChange = (typeof ConflictChange)[keyof typeof ConflictChange]

export type ConflictRecords<T> = {
  /** The server's record now. */
  current: T
  /** The record the edit started from, when it was known. */
  base: T | undefined
  mine: Partial<T>
}

export type ConflictField = {
  key: string
  base: unknown
  mine: unknown
  theirs: unknown
  changed: ConflictChange
}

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

export function isEditConflict<T = unknown>(value: unknown): value is EditConflict<T> {
  return value instanceof EditConflict
}

/**
 * True for `ErrorReason.editConflict`, or a versioned write that got a 412 or a conflict carrying the server's record;
 * any other 409 is a plain `conflict`.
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
 * Among the fields the edit sent; `base` unknown counts as both sides changing. Fields only the server changed aren't
 * listed.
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

/** The side that changed each field, and the edit's when both did. */
export function defaultChoices(fields: readonly ConflictField[]): Record<string, ConflictChoice> {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      field.changed === ConflictChange.theirs ? ConflictChoice.theirs : ConflictChoice.mine,
    ]),
  )
}

/**
 * The edit, with the server's value in every field whose choice is `theirs`. Fields without a choice take their
 * default.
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
