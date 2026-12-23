import { isNumber, isRecord, isText } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { hiddenWord, isColumnNameHidden, isNameHidden, type NamesRecords, type RelatedReader } from "./name-hidden.ts"
import { relatedIdOf } from "./related.ts"
import type { ResolvedRelation } from "./resource-types.ts"

/**
 * What `reader` calls a related record: the field the relation shows, else its resource's title. Whoever may not see
 * that field reads that it's hidden, and no other field in its place.
 */
export function relatedTitleOf(
  { show, target }: Pick<ResolvedRelation, "show" | "target">,
  record: unknown,
  { session, locale }: RelatedReader,
): string {
  if (isNameHidden({ show, target }, session)) return hiddenWord(locale)
  const shown = show === undefined ? undefined : valueAt(record, show)
  return isText(shown) ? shown : target().title(record)
}

/**
 * What stands for each related record a column or a field of `row` names, when `reader` may not see their names;
 * `undefined` when they may, or it names none.
 */
export function hiddenNamesOf(
  column: NamesRecords & { readonly key: string },
  row: unknown,
  { session, locale }: RelatedReader,
): readonly string[] | undefined {
  if (!isColumnNameHidden(column, session)) return undefined
  const { relation, named, key } = column
  const id = named === undefined && relation !== undefined ? relatedIdOf(relation, row) : valueAt(row, key)
  const ids: readonly unknown[] = Array.isArray(id) ? id : [id]
  return ids.filter((one) => one !== undefined && one !== null && one !== "").map(() => hiddenWord(locale))
}

/** The titles of a record's related ones as text, or the id of one that isn't read. */
export function relatedTextOf(relation: ResolvedRelation, row: unknown, reader: RelatedReader): string {
  const hidden = hiddenNamesOf({ key: relation.name, relation }, row, reader)
  if (hidden !== undefined) return hidden.join(", ")
  const held = valueAt(row, relation.name)
  const each = Array.isArray(held) ? held : [held]
  if (each.length > 0 && each.every(isRecord))
    return each.map((record) => relatedTitleOf(relation, record, reader)).join(", ")
  const id = relatedIdOf(relation, row)
  return (Array.isArray(id) ? id : [id])
    .map((one: unknown) => (isText(one) || isNumber(one) ? String(one) : ""))
    .join(", ")
}
