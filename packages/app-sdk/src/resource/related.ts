import { isRecord } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import type { ResolvedRelation } from "./resource-types.ts"

/** What finds the id a record has for a relation. */
export type RelatedBy = Pick<ResolvedRelation, "from" | "key" | "target">

const idIn = ({ target }: RelatedBy, held: unknown): unknown => (isRecord(held) ? target().idOf(held) : held)

/**
 * The id a record has for a relation, or the ids of one with several: the ones it holds, or those of the records it
 * carries (`customer: { id, name }`).
 */
export function relatedIdOf(relation: RelatedBy, row: unknown): unknown {
  const held = relation.from === undefined ? undefined : valueAt(row, relation.from)
  const value = held === undefined ? valueAt(row, relation.key) : held
  return Array.isArray(value) ? value.map((entry: unknown) => idIn(relation, entry)) : idIn(relation, value)
}

type HeldField = {
  readonly key: string
  readonly field?: string | undefined
  readonly relation?: ResolvedRelation | undefined
  readonly fields?: readonly HeldField[] | undefined
}

function withRelatedIds(fields: readonly HeldField[], held: unknown): unknown {
  if (Array.isArray(held)) return held.map((line: unknown) => withRelatedIds(fields, line))
  if (!isRecord(held)) return held
  const renamed = new Set(fields.map(({ field }) => field))
  const kept = Object.entries(held).filter(([key]) => !renamed.has(key))
  const own = fields.map((field) => [field.key, fieldValueOf(field, held)] as const)
  return Object.fromEntries([...kept, ...own.filter(([, value]) => value !== undefined)])
}

/** What a form's field starts with for `row`: the value under its key, or a relation's id, in its lines too. */
export function fieldValueOf(field: HeldField, row: unknown): unknown {
  if (field.relation?.from !== undefined) return relatedIdOf(field.relation, row)
  const value = valueAt(row, field.key)
  return field.fields === undefined ? value : withRelatedIds(field.fields, value)
}
