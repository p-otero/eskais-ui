import {
  FieldKind,
  permitted,
  resolveMoney,
  resolveText,
  type FieldDef,
  type Locale,
  type ResolvedField,
  type Session,
  type StandardSchema,
  withoutTransientSchema,
} from "@eskais/app-sdk"

import { isRecord } from "@/lib/narrow"

type Values = Record<string, unknown>

function emptyValue<T>(field: ResolvedField<T>): unknown {
  switch (field.kind) {
    case FieldKind.switch:
    case FieldKind.checkbox:
      return false
    case FieldKind.tags:
    case FieldKind.rows:
      return []
    case FieldKind.object:
    case FieldKind.recurrence:
      return undefined
    case FieldKind.number:
    case FieldKind.currency:
    case FieldKind.resource:
    case FieldKind.select:
    case FieldKind.radio:
    case FieldKind.date:
      return field.multiple ? [] : null
    default:
      return ""
  }
}

const never = () => false

function transientField<T>(key: string): ResolvedField<T> {
  const field = { key, label: key, kind: FieldKind.text, required: false, multiple: false, colSpan: 1 } as const
  return { ...field, readOnly: never, hidden: never, transient: true }
}

function pickFields<T>(
  all: readonly ResolvedField<T>[],
  chosen: readonly (string | FieldDef<T>)[] | undefined,
  locale: Locale | undefined,
): readonly ResolvedField<T>[] {
  if (!chosen) return all
  return chosen.flatMap((entry) => {
    const key = typeof entry === "string" ? entry : entry.key
    const base = all.find((field) => field.key === key)
    if (typeof entry === "string") return base ? [base] : []
    const own = base ?? (entry.transient === true ? transientField<T>(key) : undefined)
    if (!own) return []
    const money = entry.minorUnits !== undefined || entry.currency !== undefined
    return [
      {
        ...own,
        ...(entry.label === undefined ? {} : { label: resolveText(entry.label, locale) }),
        ...(entry.description === undefined ? {} : { description: resolveText(entry.description, locale) }),
        ...(entry.placeholder === undefined ? {} : { placeholder: resolveText(entry.placeholder, locale) }),
        ...(money ? resolveMoney([entry, own], locale?.currency) : {}),
        ...(money && own.kind === FieldKind.number ? { kind: FieldKind.currency } : {}),
        ...(entry.as === undefined ? {} : { kind: entry.as }),
        ...(entry.transient === undefined ? {} : { transient: entry.transient }),
        ...(entry.validate === undefined ? {} : { validate: entry.validate }),
      },
    ]
  })
}

/** The fields the session may see, and within a relation's, the children it may. */
function permittedFields<T>(
  fields: readonly ResolvedField<T>[],
  session: Session | undefined,
  resource: { readonly key: string },
): ResolvedField<T>[] {
  return permitted(fields, session, resource).map((field) =>
    field.fields ? { ...field, fields: permitted(field.fields, session, field.relation?.target() ?? resource) } : field,
  )
}

const passThrough: StandardSchema<Values, Values> = {
  "~standard": { version: 1, vendor: "resource-form", validate: (value) => ({ value: isRecord(value) ? value : {} }) },
}

const isBlank = (value: unknown) =>
  isRecord(value) && Object.values(value).every((entry) => entry === undefined || entry === null || entry === "")

function withoutBlankObjects(
  schema: StandardSchema<Values, Values>,
  keys: readonly string[],
): StandardSchema<Values, Values> {
  if (keys.length === 0) return schema
  const strip = (value: unknown) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).filter(([key, entry]) => !(keys.includes(key) && isBlank(entry))))
      : value
  return {
    "~standard": {
      version: 1,
      vendor: "resource-form",
      validate: (value) => schema["~standard"].validate(strip(value)),
    },
  }
}

const objectKeysOf = <T>(fields: readonly ResolvedField<T>[]) =>
  fields.filter((field) => field.kind === FieldKind.object).map((field) => field.key)

/** The schema a form checks: blank objects and the fields only in the form left out. */
function formFieldsSchema<T>(
  schema: StandardSchema<Values, Values>,
  fields: readonly ResolvedField<T>[],
): StandardSchema<Values, Values> {
  return withoutTransientSchema(withoutBlankObjects(schema, objectKeysOf(fields)), fields)
}

/** What a save sends of a form's values: not `skipped` (saved apart), a transient field or a blank object. */
function sentValues<T>(values: Values, fields: readonly ResolvedField<T>[], skipped: readonly string[]): Values {
  const objects = objectKeysOf(fields)
  const transient = new Set(fields.filter((field) => field.transient === true).map((field) => field.key))
  return Object.fromEntries(
    Object.entries(values).filter(
      ([key, value]) => !skipped.includes(key) && !transient.has(key) && !(objects.includes(key) && isBlank(value)),
    ),
  )
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((entry, index) => sameValue(entry, b[index]))
  if (isPlain(a) && isPlain(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => sameValue(a[key], b[key]))
  return false
}

/** The keys of the fields a record shows read-only: those its `hidden` leaves in for `row`. */
function shownKeys<T>(fields: readonly ResolvedField<T>[], row: T, session: Session | undefined): string[] {
  return fields.filter((field) => !field.hidden(row, { row, values: row, session })).map((field) => field.key)
}

/** The values that differ from the record as the form read it. */
function changedValues(values: Values, read: Values): Values {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => !sameValue(value, read[key])))
}

export {
  changedValues,
  emptyValue,
  formFieldsSchema,
  isBlank,
  passThrough,
  permittedFields,
  pickFields,
  sameValue,
  sentValues,
  shownKeys,
  withoutBlankObjects,
}
export type { Values }
