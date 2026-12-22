import type { ResourceService } from "../core/contracts.ts"
import { declaredFrom, type GivenDefinition } from "../field/declared.ts"
import type { Fields } from "../field/field.ts"
import type {
  DefinitionNames,
  FieldsCreate,
  FieldsFilter,
  FieldsFor,
  FieldsId,
  FieldsRow,
  FieldsUpdate,
  IdKeyOf,
  NeedsComputed,
  NeedsCurrency,
  NeedsId,
  NeedsMatch,
  NeedsRow,
} from "../field/field-types.ts"
import type { Hiding } from "../action/action-options.ts"
import { assumeType } from "../core/assume.ts"
import type { DefineOptions, ServesFields } from "./define-options.ts"
import type { ResourceServed } from "./resource-capability.ts"
import type { ResourceSummarized } from "./resource-summary.ts"
import type { Path, Resource, ResourceInputs, ResourceListed } from "./resource-types.ts"
import { createResource } from "./resource.ts"
import type { StandardSchema } from "./standard-schema.ts"

// Spec: `H` holds the fields a rule can hide, `Id` the key of the field that names the record, which no body writes.
type BodiesOf<Fs, H extends PropertyKey, Id extends PropertyKey> = {
  create: FieldsCreate<Fs, H, Id>
  update: FieldsUpdate<Fs, Id>
}

// Spec: a service written in the definition isn't inferred: it's the one its fields ask for.
type ServiceGiven<
  Service,
  T,
  Id,
  Fs extends Fields,
  Xs extends Fields,
  B extends { create: unknown; update: unknown },
> = [Service] extends [never] ? ResourceService<T, Id, FieldsFilter<Fs, Xs>, B["create"], B["update"]> : Service

/** What `defineResource` gives: a resource of the record, the bodies and the filter its fields say. */
export type DefinedResource<
  Key extends string,
  Fs extends Fields,
  Xs extends Fields,
  T,
  Service = unknown,
  S = undefined,
  A = undefined,
  H extends PropertyKey = never,
  IdKey extends PropertyKey = never,
  Made = never,
  Names extends DefinitionNames = DefinitionNames,
> = Resource<
  T,
  FieldsId<Fs, IdKey, Made>,
  FieldsFilter<Fs, Xs>,
  Key,
  { fields: Fs; filterFields: Xs; "~hidden": H; "~idKey": IdKeyOf<IdKey>; names: Names }
> &
  ResourceInputs<BodiesOf<Fs, H, IdKeyOf<IdKey>>["create"], BodiesOf<Fs, H, IdKeyOf<IdKey>>["update"]> &
  ResourceSummarized<S> &
  ResourceListed<A> &
  ResourceServed<
    ServiceGiven<Service, T, FieldsId<Fs, IdKey, Made>, Fs, Xs, BodiesOf<Fs, H, IdKeyOf<IdKey>>>,
    T,
    FieldsId<Fs, IdKey, Made>,
    FieldsFilter<Fs, Xs>,
    Key
  > & {
    /** By type only: the key a relation to it holds its id under. */
    readonly "~idField"?: [Made] extends [never] ? IdKeyOf<IdKey> : never
    /** What checks a record: its fields' own, or the one the app gave. */
    readonly schema: StandardSchema<unknown, T>
  }

type IdOption<T, IdKey, Made> = {
  /**
   * The field that names each record when it isn't `id`: `"code"`. A function for an id made of several:
   * `(row) => `${row.order}-${row.line}``.
   */
  id?: IdKey | ((row: T) => Made)
}

type NoFields = Record<never, never>

type NamesGiven<
  Group extends string,
  Tab extends string,
  Section extends string,
  Related extends string,
  Stat extends string,
> = { groups: Group; tabs: Tab; sections: Section; related: Related; stats: Stat }

type DefineOverKnownRecord<T> = <
  const Key extends string,
  const Fs extends FieldsFor<T> & Fields,
  const Xs extends Fields = NoFields,
  Service extends object = never,
  S = undefined,
  A = undefined,
  const H extends PropertyKey = never,
  const IdKey extends keyof Fs & string = never,
  Made extends string | number = never,
  Group extends string = never,
  Tab extends string = never,
  Section extends string = never,
  Related extends string = never,
  Stat extends Path<S> = never,
>(
  key: Key,
  options: DefineOptions<
    Fs,
    Xs,
    T,
    FieldsId<Fs, IdKey, Made>,
    FieldsFilter<Fs, Xs>,
    Key,
    Service,
    S,
    A,
    H,
    IdKeyOf<IdKey>,
    Group,
    Tab,
    Section,
    Related,
    Stat
  > &
    Hiding<H> &
    IdOption<T, IdKey, Made> &
    NeedsId<Fs> &
    NeedsComputed<Fs> &
    NeedsMatch<Fs> &
    NeedsCurrency<Fs, Xs> &
    NeedsRow<Fs, T> &
    ServesFields<Service, T> & {
      /** The record's, when the app has one: OpenAPI's generated schema, or a shared one. */
      schema?: StandardSchema<unknown, T>
    },
) => DefinedResource<Key, Fs, Xs, T, Service, S, A, H, IdKey, Made, NamesGiven<Group, Tab, Section, Related, Stat>>

/**
 * A resource from its fields, each declared once: the record, the create and edit bodies, the filter, the sorts and
 * the catalog's shape are inferred from them.
 *
 * `defineResource<Customer>()("customers", { … })` describes a type the app already has: a field whose value isn't
 * `Customer`'s fails, and the keys without a field stay in the row, typed and shown nowhere.
 */
export function defineResource<
  const Key extends string,
  const Fs extends Fields,
  const Xs extends Fields = NoFields,
  Service extends object = never,
  S = undefined,
  A = undefined,
  const H extends PropertyKey = never,
  const IdKey extends keyof Fs & string = never,
  Made extends string | number = never,
  Group extends string = never,
  Tab extends string = never,
  Section extends string = never,
  Related extends string = never,
  Stat extends Path<S> = never,
>(
  key: Key,
  options: DefineOptions<
    Fs,
    Xs,
    FieldsRow<Fs>,
    FieldsId<Fs, IdKey, Made>,
    FieldsFilter<Fs, Xs>,
    Key,
    Service,
    S,
    A,
    H,
    IdKeyOf<IdKey>,
    Group,
    Tab,
    Section,
    Related,
    Stat
  > &
    Hiding<H> &
    IdOption<FieldsRow<Fs>, IdKey, Made> &
    NeedsId<Fs> &
    NeedsComputed<Fs> &
    NeedsMatch<Fs> &
    NeedsCurrency<Fs, Xs> &
    NeedsRow<Fs, FieldsRow<Fs>> &
    ServesFields<Service, FieldsRow<Fs>>,
): DefinedResource<
  Key,
  Fs,
  Xs,
  FieldsRow<Fs>,
  Service,
  S,
  A,
  H,
  IdKey,
  Made,
  NamesGiven<Group, Tab, Section, Related, Stat>
>
export function defineResource<T>(): DefineOverKnownRecord<T>
export function defineResource(...given: readonly unknown[]): unknown {
  return given.length > 0 ? defined(given) : (...later: readonly unknown[]) => defined(later)
}

function defined([key, given]: readonly unknown[]): unknown {
  // Workaround: the overloads above check what they're given; a caller without types gets the engine's own errors.
  const { options, definition, made } = declaredFrom(String(key), assumeType<GivenDefinition>(given))
  return createResource(options, definition, made)
}
