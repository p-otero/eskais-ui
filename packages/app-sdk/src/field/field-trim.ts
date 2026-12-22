import { isRecord, isString } from "../core/guards.ts"
import { FieldType, TextFormat } from "./field-constants.ts"
import { saidOf } from "./field-said.ts"
import type { AnyField, Fields } from "./field.ts"

type Values = Readonly<Record<string, unknown>>

/** What `trimmedValues` reads of a field: its key, whether it's a text that goes without its outer spaces, its children. */
export type TrimField = {
  readonly key: string
  readonly trim?: boolean | undefined
  readonly fields?: readonly TrimField[] | undefined
}

/**
 * Whether a text is sent without the spaces at its ends; `undefined` for a field that isn't one. A repeated one
 * (`matches`) follows the field it repeats, so both are compared as that one is sent.
 */
export function trimOf(field: AnyField, beside: Fields = {}): boolean | undefined {
  if (field.type !== FieldType.text) return undefined
  const { trim, format, matches } = saidOf(field)
  const repeated = matches === undefined ? undefined : beside[isString(matches) ? matches : matches.field]
  const own = trim !== false && format !== TextFormat.password
  return (repeated && trimOf(repeated)) ?? own
}

/** A typed text as it's sent. Spec: one that only adds spaces around what was `saved` is no change, so it goes as saved. */
export function trimmedText(typed: unknown, saved?: unknown): unknown {
  if (!isString(typed)) return typed
  const text = typed.trim()
  return isString(saved) && saved.trim() === text && typed.includes(saved) ? saved : text
}

/** Whether it, or a child of it, is sent without its outer spaces. */
export const isTrimmed = (field: TrimField): boolean => field.trim === true || (field.fields?.some(isTrimmed) ?? false)

/** The saved line that `line` changes, by its id. */
export const savedLine = (line: Values, saved: unknown): unknown =>
  Array.isArray(saved) && line.id !== undefined && line.id !== null
    ? saved.find((entry: unknown) => isRecord(entry) && String(entry.id) === String(line.id))
    : undefined

/** `values` with each text as it's sent, its lines' and groups' too; what's as it was `saved` stays so. */
export function trimmedValues(fields: readonly TrimField[], values: Values, saved: unknown): Values {
  const changes = fields.filter(isTrimmed).flatMap(({ key, fields: children }): [string, unknown][] => {
    if (!(key in values)) return []
    const value = values[key]
    const was = isRecord(saved) ? saved[key] : undefined
    if (children === undefined) return [[key, trimmedText(value, was)]]
    if (isRecord(value)) return [[key, trimmedValues(children, value, was)]]
    if (!Array.isArray(value)) return []
    return [
      [
        key,
        value.map((line: unknown) => (isRecord(line) ? trimmedValues(children, line, savedLine(line, was)) : line)),
      ],
    ]
  })
  return changes.length === 0 ? values : { ...values, ...Object.fromEntries(changes) }
}
