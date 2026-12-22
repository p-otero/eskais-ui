import type { FieldType, Filter, NumberOp, Stage } from "./field-constants.ts"
import type { FieldPath } from "./field-path.ts"
import type { AnyField, FieldInput, Fields, FieldValue } from "./field.ts"

type Says<F, Options> = F extends { readonly options: Options } ? true : false

// Spec: what's typed twice is only in the form, without saying so.
type IsTransient<F> = F extends { readonly options: { readonly matches: string | object } }
  ? true
  : Says<F, { readonly transient: true }>

type IsComputed<F> = Says<F, { readonly computed: true }>

/** The fields a definition's `computed` works out from the row. */
export type ComputedKey<Fs> = keyof { [K in keyof Fs as IsComputed<Fs[K]> extends true ? K : never]: true }

/** Fields the server can be asked to sort by: a computed one only under the name `sortable` gives. */
export type SortKey<Fs> = keyof {
  [
    K in keyof Fs as IsComputed<Fs[K]> extends true
      ? Says<Fs[K], { readonly sortable: string }> extends true
        ? K
        : never
      : K
  ]: true
}

type IsRequired<F> = Says<F, { readonly required: true }>

type IsReadOnly<F> =
  Says<F, { readonly readOnly: true } | { readonly computed: true }> extends true
    ? true
    : [FieldInput<F>] extends [never]
      ? true
      : false

type IsWritten<F, S extends Stage> =
  IsReadOnly<F> extends true
    ? false
    : F extends { readonly options: { readonly only: infer Only extends Stage } }
      ? Only extends S
        ? true
        : false
      : true

type IsSent<F, S extends Stage> = IsTransient<F> extends true ? false : IsWritten<F, S>
type WritesId<F> = Says<F, { readonly readOnly: false }>
/**
 * Spec: the field that names a record (`IdKey`) is the backend's, which no body writes unless it says `readOnly:
 * false`; a line's `id` and an action's travel, with `never`.
 */
type SentAt<K, F, S extends Stage, IdKey extends PropertyKey> = K extends IdKey
  ? WritesId<F> extends true
    ? IsSent<F, S>
    : false
  : IsSent<F, S>
type ShowsId<F> =
  WritesId<F> extends true
    ? true
    : F extends { readonly options: { readonly column: false } }
      ? false
      : F extends { readonly options: { readonly column: unknown } } | { readonly options: { readonly label: unknown } }
        ? true
        : false

type InputKey<K, F> = F extends { readonly options: { readonly input: infer Input extends string } } ? Input : K

type Flat<T> = { [K in keyof T]: T[K] }

type RowKey<K, F> = IsTransient<F> extends true ? never : IsComputed<F> extends true ? never : K

type MayBeAbsent<F> = undefined extends FieldValue<F> ? true : false

type WithoutId<K> = K extends `${infer Name}_ids`
  ? Name
  : K extends `${infer Name}_id`
    ? Name
    : K extends `${infer Name}Ids`
      ? Name
      : K extends `${infer Name}Id`
        ? Name
        : ""

type LoadedName<K, Fs> = WithoutId<K> extends "" | keyof Fs ? `${K & string}_record` : WithoutId<K>

type LoadedKey<K, F, Fs> = Says<F, { readonly load: true }> extends true ? LoadedName<K, Fs> : never

type LoadedRecord<F> = F extends { readonly options: { readonly "~record"?: infer Record } }
  ? Says<F, { readonly multiple: true }> extends true
    ? Record[]
    : Record
  : never

/**
 * The record, from its fields: each one's value under its key, optional where the backend may leave it out. A relation
 * with `load` adds the record App SDK reads, under the key without its `_id`: `customer_id` and `customer`.
 */
export type FieldsRow<Fs> = Flat<
  {
    -readonly [K in keyof Fs as MayBeAbsent<Fs[K]> extends true ? never : RowKey<K, Fs[K]>]: FieldValue<Fs[K]>
  } & {
    -readonly [K in keyof Fs as MayBeAbsent<Fs[K]> extends true ? RowKey<K, Fs[K]> : never]?: FieldValue<Fs[K]>
  } & { -readonly [K in keyof Fs as LoadedKey<K, Fs[K], Fs>]?: LoadedRecord<Fs[K]> }
>

type IsAsked<K, F, H> = K extends H ? false : IsRequired<F>

/**
 * A create's body: what's written in a create, needed where the field says `required`. `H` are the fields a rule can
 * hide, which are only asked for while they show.
 */
export type FieldsCreate<Fs, H extends PropertyKey = never, IdKey extends PropertyKey = "id"> = {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.create, IdKey> extends true
      ? IsAsked<K, Fs[K], H> extends true
        ? InputKey<K, Fs[K]>
        : never
      : never
  ]: FieldInput<Fs[K]>
} & {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.create, IdKey> extends true
      ? IsAsked<K, Fs[K], H> extends true
        ? never
        : InputKey<K, Fs[K]>
      : never
  ]?: FieldInput<Fs[K]>
}

/** An edit's body: what's written in an edit, each optional. */
export type FieldsUpdate<Fs, IdKey extends PropertyKey = "id"> = {
  -readonly [
    K in keyof Fs as SentAt<K, Fs[K], typeof Stage.update, IdKey> extends true ? InputKey<K, Fs[K]> : never
  ]?: FieldInput<Fs[K]>
}

type OnlyUpdated<K, F, IdKey extends PropertyKey> =
  SentAt<K, F, typeof Stage.create, IdKey> extends true
    ? never
    : SentAt<K, F, typeof Stage.update, IdKey> extends true
      ? InputKey<K, F>
      : never

/** What a form holds while it's typed: a create's values, those only an edit asks, and the fields that are only in the form. */
export type FieldsForm<Fs, H extends PropertyKey = never, IdKey extends PropertyKey = "id"> = FieldsCreate<
  Fs,
  H,
  IdKey
> & {
  -readonly [K in keyof Fs as IsTransient<Fs[K]> extends true ? K : OnlyUpdated<K, Fs[K], IdKey>]?: FieldInput<Fs[K]>
}

/** What a range of numbers holds: a comparison, or both ends. */
export type NumberRange =
  | { op: Exclude<NumberOp, typeof NumberOp.between>; value: number }
  | { op: typeof NumberOp.between; min: number; max: number }

/** What a range filter holds. */
export type Range<V> = [V] extends [number] ? NumberRange : { from?: V; to?: V }

type FilterBy<F> = F extends { readonly options: { readonly filter: infer Said } }
  ? Said extends true | string
    ? Said
    : Said extends { readonly by: infer By extends string }
      ? By
      : Said extends object
        ? true
        : false
  : false

type Item<V> = V extends readonly (infer Entry)[] ? Entry : V

/** Spec: a relation filters by its id, as its form sends it; `data` has no input, so by its value. */
type FilteredValue<F> = Item<
  NonNullable<
    [FieldInput<F>] extends [never]
      ? FieldValue<F>
      : Says<F, { readonly show: string }> extends true
        ? FieldInput<F>
        : FieldValue<F>
  >
>

type FiltersByRange<F> = F extends {
  readonly type: typeof FieldType.number | typeof FieldType.money | typeof FieldType.date | typeof FieldType.datetime
}
  ? true
  : false

// Spec: a filter with no label has no control, as `filterApart` says: it's one value, in an address or from code.
type HasFilterControl<F> = F extends { readonly type: infer Kind; readonly options: infer O }
  ? FieldType extends Kind
    ? true
    : Kind extends typeof FieldType.relation
      ? true
      : O extends { readonly label: unknown }
        ? true
        : FilterBy<F> extends false
          ? false
          : true
  : true

type ApartFilterValue<F> = HasFilterControl<F> extends true ? FilterValue<F> : FilteredValue<F>

type ShownFilters<Xs> = { readonly [K in keyof Xs as HasFilterControl<Xs[K]> extends true ? K : never]: Xs[K] }

type FilterValue<F> =
  FiltersByRange<F> extends true
    ? Range<FilteredValue<F>>
    : FilterBy<F> extends typeof Filter.multiple
      ? FilteredValue<F>[]
      : FilteredValue<F>

/** The list's filter: the fields that say `filter`, and the filters that aren't fields. */
export type FieldsFilter<Fs, Xs> = {
  -readonly [K in keyof Fs as FilterBy<Fs[K]> extends false ? never : InputKey<K, Fs[K]>]?: FilterValue<Fs[K]>
} & { -readonly [K in keyof Xs]?: ApartFilterValue<Xs[K]> }

/** The key of the field with the record's id: the one the resource's `id` names, else `id`. */
export type IdKeyOf<IdKey> = [IdKey] extends [never] ? "id" : IdKey

/** The record's id: what a function makes of it, else the value of the field that names it. */
export type FieldsId<Fs, IdKey = never, Made = never> = [Made] extends [never]
  ? IdKeyOf<IdKey> extends keyof Fs
    ? NonNullable<FieldValue<Fs[IdKeyOf<IdKey>]>>
    : never
  : Widened<Made>

// Spec: an id made of a template is text, not its pattern: an address or a service gives it back as plain text.
type Widened<Made> = Made extends string ? string : Made extends number ? number : never

/** The fields with a label: all but `data`. */
export type LabelledKey<Fs, IdKey extends PropertyKey = "id"> = keyof {
  [
    K in keyof Fs as Fs[K] extends { readonly type: typeof FieldType.data }
      ? never
      : K extends IdKey
        ? ShowsId<Fs[K]> extends true
          ? K
          : never
        : K
  ]: true
}

/** Fields that describe records of a type `T` the app already has: each one's value must be `T`'s. */
export type FieldsFor<T> = {
  readonly [K in keyof T]?: AnyField & { readonly "~types": { readonly value: T[K] } }
}

/** The names a definition gives to its parts that have words of their own. */
export type DefinitionNames = {
  readonly groups: string
  readonly tabs: string
  readonly sections: string
  readonly related: string
  readonly stats: string
}

/** A resource's fields, and its filters that aren't. */
export type Definition = {
  readonly fields: Fields
  readonly filterFields: Fields
  /** By type only: the keys of the fields a rule can hide. */
  readonly "~hidden"?: PropertyKey
  /** By type only: the key of the record's id, `"id"` unless `id: "code"` names another. */
  readonly "~idKey"?: PropertyKey
  /** Carried by type only. */
  readonly names?: DefinitionNames
}

type HiddenIn<D> = D extends { readonly "~hidden": infer H extends PropertyKey } ? H : never
type IdKeyIn<D> = D extends { readonly "~idKey": infer K extends PropertyKey } ? K : "id"

/** What a resource's definition says of its records, by type only. */
export type DefinitionTypes<T, Id, F, D extends Definition> = {
  readonly row: T
  readonly id: Id
  readonly create: FieldsCreate<D["fields"], HiddenIn<D>, IdKeyIn<D>>
  readonly update: FieldsUpdate<D["fields"], IdKeyIn<D>>
  readonly filter: F
}

/** Any field's words: what a definition known only as a resource, or rows of another one, can say. */
export type AnyFieldWords = string | AnyFieldSentences
type NamedTexts = { readonly [name: string]: string | undefined }
type AnyFieldSentences = {
  readonly label: string
  readonly description?: string
  readonly placeholder?: string
  readonly empty?: string
  readonly allLabel?: string
  readonly tokens?: NamedTexts
  readonly values?: NamedTexts
  readonly suggestions?: NamedTexts
  readonly fields?: { readonly [name: string]: AnyFieldWords | undefined }
}

type OptionName<List> = List extends readonly { readonly value: infer V extends string | number }[] ? `${V}` : never

type ByName<Names extends string, Words> = { readonly [N in Names]?: Words }

type Chosen<F> = `${Item<NonNullable<FieldValue<F>>> & (string | number)}`

type FieldSentences<F, O> = { readonly label: string } & (O extends { readonly description: unknown }
  ? { readonly description?: string }
  : unknown) &
  (O extends { readonly placeholder: unknown } ? { readonly placeholder?: string } : unknown) &
  (O extends { readonly column: { readonly empty: unknown } } ? { readonly empty?: string } : unknown) &
  (O extends { readonly filter: { readonly allLabel: unknown } } ? { readonly allLabel?: string } : unknown) &
  (O extends { readonly filter: { readonly tokens: infer List } }
    ? { readonly tokens?: ByName<OptionName<List>, string> }
    : unknown) &
  (O extends { readonly suggestions: infer List extends readonly unknown[] }
    ? { readonly suggestions?: ByName<OptionName<List>, string> }
    : unknown) &
  (F extends { readonly type: typeof FieldType.choice } ? { readonly values?: ByName<Chosen<F>, string> } : unknown) &
  (O extends { readonly fields: infer Children extends Fields }
    ? { readonly fields?: { readonly [K in LabelledKey<Children>]?: FieldWords<Children[K]> } }
    : unknown)

type SentencesOf<F> = F extends { readonly type: infer Kind; readonly options: infer O }
  ? FieldType extends Kind
    ? AnyFieldSentences
    : Flat<FieldSentences<F, O>>
  : never

/**
 * A field's words in another language: its label, or an object with the other words it says too. Lines and a group have
 * theirs under `fields`, as a line's own `description` is another word than its lines'.
 */
export type FieldWords<F> = string | SentencesOf<F>

/** The words of some fields: `data` shows nowhere, so it has none, nor an id nothing shows. */
export type FieldsWords<Fs, IdKey extends PropertyKey = "id"> = {
  readonly [K in LabelledKey<Fs, IdKey>]: string | (K extends keyof Fs ? SentencesOf<Fs[K]> : never)
}

type NamesOf<D extends Definition> = D extends { readonly names: infer Names extends DefinitionNames }
  ? Names
  : DefinitionNames

type NamedParts<N extends DefinitionNames> = ([N["groups"]] extends [never]
  ? unknown
  : {
      readonly groups?: ByName<N["groups"], string | { readonly label?: string; readonly description?: string }>
    }) &
  ([N["tabs"]] extends [never] ? unknown : { readonly tabs?: ByName<N["tabs"], string> }) &
  ([N["sections"]] extends [never] ? unknown : { readonly sections?: ByName<N["sections"], string> }) &
  ([N["related"]] extends [never] ? unknown : { readonly related?: ByName<N["related"], AnyFieldWords> })

/**
 * What a translation words, typed from the definition: a missing label fails, and so does a word for a field, a group
 * or a tab that isn't there.
 */
export type DefinitionWords<D extends Definition> = {
  readonly one: string
  readonly other: string
  readonly fields: FieldsWords<D["fields"] & ShownFilters<D["filterFields"]>, IdKeyIn<D>>
  /** The form's submit buttons. */
  readonly submit?: { readonly create?: string; readonly update?: string }
  /** The sentence over the list and the figures beside it. */
  readonly summary?: { readonly line?: string } & ([NamesOf<D>["stats"]] extends [never]
    ? unknown
    : { readonly stats?: ByName<NamesOf<D>["stats"], AnyFieldWords> })
  /** The notice of rows newer than the list's. */
  readonly newRows?: string
} & NamedParts<NamesOf<D>>

type Typed = { readonly "~types": { readonly row: unknown } }

/** A resource's record: `Row<typeof orders>`. */
export type Row<R extends Typed> = R["~types"]["row"]
/** The body of a resource's create. */
export type CreateInput<R extends { readonly "~types": { readonly create: unknown } }> = R["~types"]["create"]
/** The body of a resource's edit. */
export type UpdateInput<R extends { readonly "~types": { readonly update: unknown } }> = R["~types"]["update"]
/** What a resource's list filters by. */
export type ListFilter<R extends { readonly "~types": { readonly filter: unknown } }> = R["~types"]["filter"]

type IsPath<C extends string, Fs> =
  C extends Exclude<keyof Fs, ComputedKey<Fs>>
    ? true
    : C extends `${string}.${string}`
      ? C extends FieldPath<Fs, true>
        ? true
        : false
      : false

// Spec: the `currencyField`s of `Fs` that neither `Beside`, the same record's fields, nor `Above`, the ones of the record
// it's in, has.
type CurrencyKeys<Fs, Beside = Fs, Above = Record<never, never>> = {
  [K in keyof Fs]: Fs[K] extends { readonly options: { readonly currencyField: infer C extends string } }
    ? string extends C
      ? never
      : true extends IsPath<C, Beside> | IsPath<C, Above>
        ? never
        : C
    : Fs[K] extends { readonly options: { readonly fields: infer Children extends Fields } }
      ? CurrencyKeys<Children, Children, Beside>
      : never
}[keyof Fs]

/** Spec: each names its mistake in the compiler's message; `unknown` when there's none. */
export type NeedsId<Fs> = Fs extends { readonly id: AnyField }
  ? unknown
  : {
      readonly id:
        | 'A record needs an id: a field `id: number()`, or beside `fields` the one that names it, `id: "code"`'
        | (keyof Fs & string)
        | object
    }
type NeedsCurrencies<Missing> = [Missing] extends [never]
  ? unknown
  : { "currencyField names no field of this resource": Missing }
/** A filter's currency is a field of the record too. */
export type NeedsCurrency<Fs, Xs = unknown> = NeedsCurrencies<CurrencyKeys<Fs> | CurrencyKeys<Xs, Fs>>

type ChildrenOf<F> = F extends { readonly options: { readonly fields: infer Children extends Fields } }
  ? Children
  : Record<never, never>

type Unless<Key, Message extends string> = [Key] extends [never] ? unknown : { readonly [M in Message]: Key }

type WorkedOut<F> = F extends { readonly options: { readonly computed: infer Said } } ? keyof Said : never

type NestedMatches<Fs> = { [K in keyof Fs]: keyof MatchedIn<ChildrenOf<Fs[K]>> }[keyof Fs]

type NestedUncomputed<Fs> = {
  [K in keyof Fs]: Exclude<ComputedKey<ChildrenOf<Fs[K]>>, WorkedOut<Fs[K]>> | NestedUncomputed<ChildrenOf<Fs[K]>>
}[keyof Fs]

// Spec: a `display` that names no row, or no `display`, asks for nothing.
type RowRead<F> = F extends {
  readonly options: { readonly display: (value: never, row: infer R) => unknown }
}
  ? R
  : unknown

type DisplayedWithout<Fs, T> = {
  [K in keyof Fs]:
    | (unknown extends RowRead<Fs[K]> ? never : [T] extends [RowRead<Fs[K]>] ? never : K)
    | DisplayedInside<ChildrenOf<Fs[K]>>
}[keyof Fs]

type DisplayedInside<Fs> = [keyof Fs] extends [never] ? never : DisplayedWithout<Fs, FieldsRow<Fs>>

/** What each `display` says it reads is in the row, or in the line or the group its field is in. */
export type NeedsRow<Fs, T> = Unless<DisplayedWithout<Fs, T>, "display reads what this field's row doesn't have">

type FilteredComputed<Fs> = {
  [K in ComputedKey<Fs> & keyof Fs]: FilterBy<Fs[K]> extends false ? never : K
}[ComputedKey<Fs> & keyof Fs]

/** Each `computed` field has its function, and none asks what only the server or the record itself can do. */
export type NeedsComputed<Fs> = ([ComputedKey<Fs>] extends [never]
  ? unknown
  : { readonly computed: { readonly [K in ComputedKey<Fs>]: unknown } }) &
  Unless<FilteredComputed<Fs>, "a computed field can't filter: the server doesn't have it"> &
  Unless<NestedUncomputed<Fs>, "a computed field of a line or a group needs its function in their `computed`"> &
  Unless<NestedMatches<Fs>, "matches is for the record's own fields, not for a line's or a group's">

type MatchedIn<Fs> = {
  [K in keyof Fs as Fs[K] extends { readonly options: { readonly matches: string | object } } ? K : never]: Fs[K]
}

type MatchOf<F> = F extends { readonly options: { readonly matches: infer Said } }
  ? Said extends { readonly field: infer Name }
    ? Name
    : Said
  : never

type MatchesNothing<Fs> = {
  [K in keyof Fs]: Exclude<MatchOf<Fs[K]>, Exclude<keyof Fs, K | ComputedKey<Fs>>>
}[keyof Fs]

type MatchesRepeated<Fs> = {
  [K in keyof Fs]: Extract<MatchOf<Fs[K]>, Exclude<keyof MatchedIn<Fs>, K>>
}[keyof Fs]

/** What's typed twice names another field of the same form, and one that repeats none itself. */
export type NeedsMatch<Fs> = Unless<MatchesNothing<Fs>, "matches names no other field of this form"> &
  Unless<MatchesRepeated<Fs>, "matches names a field that repeats another one itself">
