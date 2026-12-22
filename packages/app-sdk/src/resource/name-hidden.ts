import { saidOf } from "../field/field-said.ts"
import type { AnyField } from "../field/field.ts"
import { ownText } from "../i18n/current-locale.ts"
import { hiddenEn } from "../i18n/catalog-en-parts.ts"
import type { Locale } from "../i18n/locale.ts"
import { showsTo } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { ResolvedColumn } from "./resource-resolved.ts"
import type { ResolvedRelation } from "./resource-types.ts"

const english = { history: hiddenEn }

/** Who reads a related record's name: whoever may not see the field that names it reads that it's hidden. */
export type RelatedReader = {
  readonly session: Session | null | undefined
  /** The language of the word in its place; the app's by default. */
  readonly locale?: Locale | undefined
}

type ShownRelation = { readonly show?: string | undefined; readonly target: ResolvedRelation["target"] }

/** Whether the person sees the field: only while its `can` answers `true`. */
export const isShownTo = (field: AnyField, session: RelatedReader["session"]): boolean =>
  showsTo(saidOf(field).can, session)

/** What stands for a value the person may not see: "Hidden", as in a record's history. */
export const hiddenWord = (locale: Locale | undefined): string =>
  ownText(english, "history.hiddenValue", undefined, locale)

/**
 * Whether the person of `session` may not see what names a relation's records: the related resource's own `can` over
 * the field `show` says. The relation stays, with `hiddenWord` in the name's place.
 */
export function isNameHidden({ show, target }: ShownRelation, session: RelatedReader["session"]): boolean {
  const field = show === undefined ? undefined : target().fields[show]
  return field !== undefined && !isShownTo(field, session)
}

/** What a column or a field shows of a related record: its own relation, or the one whose name it is. */
export type NamesRecords = Pick<ResolvedColumn<unknown>, "relation" | "relationPath"> & {
  readonly named?: ShownRelation | undefined
}

/** Whether what a column shows is a related record's name the person may not see. */
export function isColumnNameHidden(
  { relation, relationPath, named }: NamesRecords,
  session: RelatedReader["session"],
): boolean {
  const shown = named ?? (relationPath === undefined ? relation : undefined)
  return shown !== undefined && isNameHidden(shown, session)
}
