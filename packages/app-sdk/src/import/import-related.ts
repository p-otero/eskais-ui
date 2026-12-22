import { FieldKind, RelationKind } from "../core/constants.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import type { ResolvedField } from "../resource/resource.ts"
import { relatedTitleOf } from "../resource/related-title.ts"
import { resolveRelations, type RelationContext } from "../resource/relations.ts"
import { valueAt } from "../services/memory-query.ts"

import type { ImportRow } from "./import.ts"

/** `rows` with the titles of the records they name, and an issue for each that doesn't exist. */
export async function withRelated<T>(
  fields: readonly ResolvedField<T>[],
  rows: readonly ImportRow<T>[],
  context: RelationContext,
  missing: (id: string) => string,
): Promise<ImportRow<T>[]> {
  const related = fields.flatMap((field) => {
    const pointer = field.kind === FieldKind.resource ? (field.relation?.target ?? field.resource) : undefined
    const target = pointer?.()
    return target ? [{ key: field.key, target, relation: field.relation ?? { target: () => target } }] : []
  })
  const found = await Promise.all(
    related.map(async ({ key, target, relation }) => {
      const ids = [...new Set(rows.flatMap((row) => idsAt(row.values, key)))]
      if (ids.length === 0) return { key, relation, records: new Map<string, unknown>() }
      const records = await resolveRelations(
        { relations: { related: { kind: RelationKind.manyToMany, target: () => target, key } } },
        [{ [key]: ids }],
        ["related"],
        context,
      )
      const list: unknown = isRecord(records[0]) ? records[0].related : undefined
      const byId = new Map<string, unknown>()
      for (const record of Array.isArray(list) ? list : []) byId.set(target.idKey(target.idOf(record)), record)
      return { key, relation, records: byId }
    }),
  )
  return rows.map((row) => {
    const issues = [...row.issues]
    const titles: Record<string, string> = {}
    for (const { key, relation, records } of found) {
      for (const id of idsAt(row.values, key)) {
        const record = records.get(id)
        if (record === undefined) {
          issues.push({ field: key, message: missing(id) })
          continue
        }
        const title = relatedTitleOf(relation, record, { session: context.session })
        titles[key] = titles[key] === undefined ? title : `${titles[key]}, ${title}`
      }
    }
    return { ...row, issues, ...(Object.keys(titles).length > 0 ? { titles } : {}) }
  })
}

function idsAt(values: unknown, key: string): string[] {
  const raw = valueAt(values, key)
  const list: readonly unknown[] = Array.isArray(raw) ? raw : [raw]
  return list.flatMap((entry) => (isString(entry) || isNumber(entry) ? [String(entry)] : []))
}
