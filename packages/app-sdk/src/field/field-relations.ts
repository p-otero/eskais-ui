import type { Relations } from "../resource/relations.ts"
import type { ResolvedRelation } from "../resource/resource-types.ts"
import { rulesOf } from "./field-rules.ts"
import type { AnyField, Fields } from "./field.ts"

/** A relation field as the engine reads it; `undefined` for any other field. */
export function relationIn(key: string, field: AnyField, fields: Fields): ResolvedRelation | undefined {
  return rulesOf(field.type)?.relation?.(key, field, fields)
}

/** The relations a definition's fields say, for what reads, embeds and invalidates related records. */
export function relationsOf(fields: Fields): Relations {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, field]) => {
      const related = rulesOf(field.type)?.related?.(key, field, fields)
      return related === undefined ? [] : [related]
    }),
  )
}
