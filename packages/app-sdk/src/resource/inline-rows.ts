import type { Relations } from "./relations.ts"
import type { InlineWords } from "./inline-row-fields.ts"
import type { ResolvedField } from "./resource-types.ts"
import { inlineRowsOf } from "./relation-support.ts"

/** The records of each inline `hasMany`, as fields of the form that edits them; none without one. */
export const inlineRows = <T>(relations: Relations, words: InlineWords): ResolvedField<T>[] =>
  inlineRowsOf<T>(relations, words)
