import { FormStage, RelationKind } from "../core/constants.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { amountFieldsOf, type AmountField } from "./amounts.ts"
import { relatedIdOf } from "./related.ts"
import { resolveRelations } from "./relation-support.ts"
import type { BelongsTo, RelationContext } from "./relations.ts"
import type { AnyResource } from "./resource-types.ts"

type Values = Readonly<Record<string, unknown>>
type AmountRelation = { readonly name: string; readonly relation: BelongsTo; readonly reads: readonly string[] }

/** The relations a resource's amounts take their currency through, with the paths they read: `invoice.currency`. */
export function amountRelations(resource: AmountResource): AmountRelation[] {
  const reads = new Set(
    [FormStage.create, FormStage.edit].flatMap((stage) =>
      resource.formFields(stage).flatMap((field) => field.reads ?? []),
    ),
  )
  return Object.entries(resource.relations).flatMap(([name, relation]) => {
    const own = [...reads].filter((path) => path.startsWith(`${name}.`))
    return relation.kind === RelationKind.belongsTo && own.length > 0 ? [{ name, relation, reads: own }] : []
  })
}

type AmountResource = Pick<AnyResource, "formFields" | "relations">

/**
 * The related records the currencies of each of `rows` are in, by their relation's name, each relation read with one
 * `getMany`. A new payment names its invoice by id, and its cents are the invoice's currency's.
 */
export async function amountRecordsOf(
  resource: AmountResource,
  rows: readonly unknown[],
  record: unknown,
  context: RelationContext,
): Promise<Values[]> {
  const found = amountRelations(resource)
  if (found.length === 0) return rows.map(() => ({}))
  const pointers = rows.map((values): Values => {
    const given: Values = isRecord(values) ? values : {}
    return Object.fromEntries(
      found.flatMap(({ name, relation }): [string, unknown][] => {
        const saved = relatedIdOf(relation, record)
        const id = relation.key in given ? given[relation.key] : saved
        const own = valueAt(given, name)
        const copy = isRecord(own) ? own : valueAt(record, name)
        const held = isRecord(own) ? own.id : saved
        const isSame = isRecord(copy) && id !== undefined && String(id) === String(held)
        return [[relation.key, id], ...(isSame ? [[name, copy] satisfies [string, unknown]] : [])]
      }),
    )
  })
  const relations = Object.fromEntries(
    // Spec: the values hold the id under the relation's `key`, wherever the record keeps it.
    found.map(({ name, relation: { from: _from, ...relation } }) => [name, relation]),
  )
  const paths = found.flatMap(({ reads }) => reads)
  const resolved = await resolveRelations({ relations }, pointers, paths, context)
  return resolved.map((row) =>
    Object.fromEntries(
      found.map(({ name }) => {
        const held = valueAt(row, name)
        return [name, isRecord(held) ? held : undefined]
      }),
    ),
  )
}

const asksRecord = (field: AmountField): boolean =>
  isFunction(field.currency) || (field.fields?.some(asksRecord) ?? false)

/** Values a record was given, to read their amounts by: those of an audit's entry, or of a side of a history's. */
export type RecordChange = {
  readonly values: unknown
  /** The record they're of, where it's at hand. */
  readonly record?: unknown
  /** Its id, to read it by where it isn't. */
  readonly id?: unknown
}

async function savedRecords(
  resource: AnyResource,
  changes: readonly RecordChange[],
  context: RelationContext,
): Promise<unknown[]> {
  const missing = changes.flatMap(({ record, id }) => (record === undefined && id !== undefined ? [String(id)] : []))
  if (missing.length === 0) return changes.map(({ record }) => record)
  const saved: BelongsTo = { kind: RelationKind.belongsTo, target: () => resource, key: "id" }
  const ids = [...new Set(missing)]
  const read = await resolveRelations<Values>(
    { relations: { saved } },
    ids.map((id) => ({ id })),
    ["saved"],
    context,
  )
  const byId = new Map(ids.map((id, index) => [id, valueAt(read[index], "saved")]))
  return changes.map(({ record, id }) => record ?? byId.get(String(id)))
}

const over = (record: unknown, values: unknown): Values => ({
  ...(isRecord(record) ? record : {}),
  ...(isRecord(values) ? values : {}),
})

/**
 * The record under each of `changes`, with the related ones its amounts take their currency from, read once each. What
 * can't be read stays out, and `shownValues` and `amountText` say its currency is unknown.
 */
export async function amountRecords(
  resource: AnyResource,
  changes: readonly RecordChange[],
  context: RelationContext,
): Promise<unknown[]> {
  if (!amountFieldsOf(resource).some(asksRecord) && amountRelations(resource).length === 0)
    return changes.map(({ record }) => record)
  const records = await savedRecords(resource, changes, context)
  const rows = changes.map(({ values }, index) => {
    const row = over(records[index], values)
    const ids = amountRelations(resource).map(({ relation }): [string, unknown] => [
      relation.key,
      relation.key in row ? row[relation.key] : relatedIdOf(relation, row),
    ])
    return { ...row, ...Object.fromEntries(ids) }
  })
  const related = await amountRecordsOf(resource, rows, undefined, context)
  return records.map((record, index) => over(record, related[index]))
}
