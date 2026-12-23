import { RefusalSubject } from "../core/refusal.ts"
import { RelationKind } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import { childComputed, inputKeyOf, isComputed, isData, isReadable, saidOf } from "../field/field-said.ts"
import type { AnyField, Fields } from "../field/field.ts"
import type { Locale } from "../i18n/locale.ts"
import { amountFieldsOf, shownValues } from "./amounts.ts"
import { hiddenWord, isNameHidden, isShownTo, type RelatedReader } from "./name-hidden.ts"
import type { AnyResource } from "./resource-types.ts"

type Values = Readonly<Record<string, unknown>>
type Reader = RelatedReader["session"]

const fieldNamed = (fields: Fields, name: string): AnyField | undefined =>
  fields[name] ??
  Object.entries(fields).find(([key, field]) => inputKeyOf(key, field) === name || saidOf(field).sortable === name)?.[1]

// Spec: a relation read apart is named as its record, `customer`, and its field as its id, `customerId`.
function fieldOfLoaded({ fields, relations }: AnyResource, name: string): AnyField | undefined {
  const relation = relations[name]
  return relation !== undefined && "from" in relation ? fields[relation.from ?? ""] : undefined
}

// Security: a relation keeps its place without its records' names, and their order would tell them.
const NamedFor = { reading: "reading", sorting: "sorting" } as const
type NamedFor = (typeof NamedFor)[keyof typeof NamedFor]

function isShownAt(field: AnyField | undefined, rest: readonly string[], session: Reader, purpose: NamedFor): boolean {
  if (field === undefined) return true
  if (isData(field) || !isShownTo(field, session)) return false
  const [next, ...deeper] = rest
  const { fields, resource, show } = saidOf(field)
  const hidesName = () => resource !== undefined && isNameHidden({ show, target: resource }, session)
  if (next === undefined) return purpose === NamedFor.reading || !hidesName()
  if (fields !== undefined) return isShownAt(fields[next], deeper, session, purpose)
  if (resource === undefined) return true
  // Spec: what a relation shows can be `data` in its resource, which hides it from no one.
  return rest.join(".") === show ? !hidesName() : isNamedFor(resource(), rest.join("."), session, purpose)
}

function isNamedFor(resource: AnyResource, name: string, session: Reader, purpose: NamedFor): boolean {
  const [head = "", ...rest] = name.split(".")
  return isShownAt(fieldNamed(resource.fields, head) ?? fieldOfLoaded(resource, head), rest, session, purpose)
}

/**
 * Whether an agent may name it to export or write: what the resource declares and hides from the person, never. A
 * path through a relation asks the related resource's own field.
 */
export function isNamedTo(resource: AnyResource, name: string, session: Reader): boolean {
  return isNamedFor(resource, name, session, NamedFor.reading)
}

// Spec: a filter the resource declares says itself who sees it, also over a field that's `data`.
function isFilteredTo(resource: AnyResource, name: string, session: Reader): boolean {
  const filter = resource.filterFields[name]
  if (filter === undefined) return isNamedTo(resource, name, session)
  const field = fieldNamed(resource.fields, name)
  return isShownTo(filter, session) && (field === undefined || isShownTo(field, session))
}

/** Whether an agent may give `name` as `subject`: a filter, a column to sort by, or any other field. */
export function isNamedAs(subject: RefusalSubject, resource: AnyResource, name: string, session: Reader): boolean {
  if (subject === RefusalSubject.filter) return isFilteredTo(resource, name, session)
  return isNamedFor(
    resource,
    name,
    session,
    subject === RefusalSubject.sortableColumn ? NamedFor.sorting : NamedFor.reading,
  )
}

type Reading = {
  readonly session: Reader
  /** The language of what stands for a related record's hidden name. */
  readonly locale: Locale | undefined
  /** What a value no field names becomes: gone from a record, kept in an answer that isn't one. */
  readonly keepsUnnamed: boolean
  /** The key of the record's id, which an agent names it by. */
  readonly idField?: string | undefined
}

function readRelated(target: AnyResource, show: string | undefined, value: unknown, reading: Reading): unknown {
  if (Array.isArray(value)) return value.map((entry) => readRelated(target, show, entry, reading))
  if (!isRecord(value)) return value
  // Spec: what a relation shows can be `data` in its resource; a `can` there leaves the word in its place.
  const own =
    show !== undefined && show in value
      ? {
          [show]: isNameHidden({ show, target: () => target }, reading.session)
            ? hiddenWord(reading.locale)
            : value[show],
        }
      : {}
  return { ...readFields(target.fields, value, { ...reading, idField: target.idField }), ...own }
}

function readValue(field: AnyField, value: unknown, reading: Reading): unknown {
  const { fields, resource, show } = saidOf(field)
  if (resource !== undefined) return readRelated(resource(), show, value, reading)
  if (fields === undefined) return value
  if (Array.isArray(value))
    return value.map((entry: unknown) =>
      isRecord(entry) ? readFields(fields, entry, { ...reading, idField: "id" }) : entry,
    )
  return isRecord(value) ? readFields(fields, value, { ...reading, idField: "id" }) : value
}

function readFields(fields: Fields, values: Values, reading: Reading): Values {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]): [string, unknown][] => {
      if (key === (reading.idField ?? "id")) return [[key, value]]
      const field = fieldNamed(fields, key)
      if (field === undefined) return reading.keepsUnnamed ? [[key, value]] : []
      return isReadable(field) && isShownTo(field, reading.session) ? [[key, readValue(field, value, reading)]] : []
    }),
  )
}

function readRow(resource: AnyResource, row: Values, reading: Reading): Values {
  // Spec: a resource without fields says nothing of what it shows.
  if (Object.keys(resource.fields).length === 0) return shownValues(amountFieldsOf(resource), row)
  const children = Object.entries(resource.relations).flatMap(([name, relation]): [string, unknown][] => {
    const rows = row[name]
    if (relation.kind !== RelationKind.hasMany || !Array.isArray(rows)) return []
    const target = relation.target()
    return [[name, rows.map((child: unknown) => (isRecord(child) ? readRow(target, child, reading) : child))]]
  })
  const own = Object.fromEntries(Object.entries(row).filter(([key]) => children.every(([name]) => name !== key)))
  return {
    // Spec: amounts first, since their currency can be `data`, in a line or a related record too.
    ...readFields(resource.fields, shownValues(amountFieldsOf(resource), own), {
      ...reading,
      idField: resource.idField,
    }),
    ...Object.fromEntries(children),
  }
}

export type SeenOptions = {
  /** Keeps what no field names: an action's answer can be the backend's own, not a record. */
  readonly keepsUnnamed?: boolean
}

/**
 * A record as an agent reads it: what the person of `session` sees and no more, its amounts in the unit people read.
 * Its `data`, what `can` hides and what no field names are out. Several records, each; without a resource, as it is.
 */
export function seenRecord(
  resource: AnyResource | undefined,
  value: unknown,
  session: Reader,
  { keepsUnnamed = false }: SeenOptions = {},
): unknown {
  if (resource === undefined) return value
  if (Array.isArray(value)) return value.map((each: unknown) => seenRecord(resource, each, session, { keepsUnnamed }))
  return isRecord(value) ? readRow(resource, value, { session, locale: resource.locale, keepsUnnamed }) : value
}

/** `row` with what its `lines` or `group` at `key` holds as the person of `session` sees it; as it is for any other. */
export function withSeenChildren<T>(resource: AnyResource, key: string, row: T, session: Reader): T {
  const field = resource.fields[key]
  if (field === undefined || saidOf(field).fields === undefined || !isRecord(row)) return row
  const reading: Reading = { session, locale: resource.locale, keepsUnnamed: false }
  const held = row[key]
  const withComputed = (seen: unknown, whole: unknown) =>
    isRecord(seen) && isRecord(whole) ? { ...seen, ...computedIn(field, whole, session) } : seen
  const seen = readValue(field, held, reading)
  return {
    ...row,
    [key]:
      Array.isArray(seen) && Array.isArray(held)
        ? seen.map((entry: unknown, index) => withComputed(entry, held[index]))
        : withComputed(seen, held),
  }
}

function computedIn(parent: AnyField, values: Values, session: Reader): Values {
  return Object.fromEntries(
    Object.entries(saidOf(parent).fields ?? {}).flatMap(([key, field]): [string, unknown][] => {
      const work = childComputed(parent, key)
      return work !== undefined && isComputed(field) && isShownTo(field, session) ? [[key, work(values)]] : []
    }),
  )
}
