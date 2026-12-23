import type { CreateMode, RelationDenied } from "../core/constants.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { FieldType, type Loaded } from "./field-constants.ts"
import { installRelationSupport } from "../resource/relations.ts"
import { resourceNamed } from "../resource/registered.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { CarriedPath, FieldPath } from "./field-path.ts"
import { relationRules } from "./types/relation-rules.ts"
import { bareField, type Field, type FieldOptions, type NoUi } from "./field.ts"
import { withPart, type ListLimits, type Nullable } from "./field-functions.ts"

type RowIn<R> = R extends { readonly "~types": { readonly row: infer T } } ? T : never
type IdIn<R> = R extends { readonly "~types": { readonly id: infer Id } } ? Id : never

export type RelationOptions = Omit<FieldOptions<never>, "validate" | "schema" | "display" | "transient" | "computed"> &
  ListLimits & {
    /** The key a create or an edit sends the chosen id under, when it isn't the field's: `"customer_id"`. */
    input?: string
    /** Several records: the field holds a list. */
    multiple?: boolean
    /**
     * The record holds the bare id (`customer_id: 7`) and App SDK reads what `show` names, in batches. Without it the
     * backend sends `{ id, [show] }`.
     */
    load?: boolean
    /**
     * More of the related record in the list, each a column after this one: `["email", "country.name"]`. Each shows as its
     * own resource declares it, and what the row doesn't bring is read in batches.
     */
    columns?: readonly string[]
    /** Creates what's typed when no record matches, from the text or in a form. */
    create?: boolean | CreateMode
    /** What shows when the person can't read the other resource: the id by default. */
    denied?: RelationDenied
  }

type IdKeyIn<R> = R extends { readonly "~idField"?: infer Key } ? NamedBy<NonNullable<Key>> : "id"

type NamedBy<Key> = [Key] extends [string] ? Key : "id"

type Snapshot<R, Show extends PropertyKey> = {
  -readonly [K in (IdKeyIn<R> | Show) & keyof RowIn<R>]: RowIn<R>[K]
}

type Many<V, O> = O extends { multiple: true } ? V[] : V

type Held<V, O> = O extends { loaded: typeof Loaded.detail }
  ? Nullable<Many<V, O>, O> | undefined
  : Nullable<Many<V, O>, O>

type HeldRelation<Snap, Id, O> = Held<O extends { load: true } ? Id : Snap, O>

/** The part of the options a relation's own arguments give. */
export type RelationPart<Show, Record = unknown, R = AnyResource> = {
  readonly resource: () => R
  readonly show: Show
  /** By type only: the record `load` reads. */
  readonly "~record"?: Record
}

type FieldsIn<R> = R extends { readonly fields: infer Fs } ? Fs : never

/**
 * Another resource's record: the row carries its id and `show` (`customer: { id, name }`), the column links to it, and
 * the form picks it by name and sends its id. The resource comes as a function, so modules load in any order.
 */
export function relationField<
  R extends AnyResource,
  const Show extends keyof RowIn<R> & string,
  const O extends RelationOptions,
>(
  resource: () => R,
  options: O & { readonly show: Show; readonly columns?: readonly FieldPath<FieldsIn<R>>[] },
): Field<
  typeof FieldType.relation,
  HeldRelation<Snapshot<R, Show>, IdIn<R>, O>,
  Nullable<Many<IdIn<R>, O>, O>,
  O & RelationPart<Show, RowIn<R>, R>,
  NoUi
> {
  installRelationSupport()
  return bareField(FieldType.relation, withPart(options, { resource }), relationRules)
}

/** The app's resources by key, for `relationTo`, registered by declaration merging as the permissions are. */
export interface Resources {}

type ResourceKey = [keyof Resources] extends [never] ? string : keyof Resources & string

/**
 * `relationField` for the second of two resources that name each other: by its key, with the schema of what the record
 * carries of it, since TypeScript can't infer two resources from each other. With `load`, the record holds its `id`.
 */
export function relationToField<
  Snap extends { readonly id: unknown },
  const Show extends Exclude<keyof Snap, "id"> & string,
  const O extends RelationOptions,
>(
  key: ResourceKey,
  carries: StandardSchema<unknown, Snap>,
  options: O & { readonly show: Show; readonly columns?: readonly CarriedPath<Snap>[] },
): Field<
  typeof FieldType.relation,
  HeldRelation<Snap, Snap["id"], O>,
  Nullable<Many<Snap["id"], O>, O>,
  O & RelationPart<Show, Snap> & { readonly carries: StandardSchema<unknown, Snap> },
  NoUi
> {
  installRelationSupport()
  return bareField(
    FieldType.relation,
    withPart(options, { resource: () => resourceNamed(key), carries }),
    relationRules,
  )
}
