import type { HidesNothing } from "../action/action-options.ts"
import type { Idempotency, ListHistory, ResourceAction, SortDirection } from "../core/constants.ts"
import type { ResourceService } from "../core/contracts.ts"
import type { Fields, FieldValue } from "../field/field.ts"
import type { ComputedKey, FieldsCreate, FieldsForm, FieldsUpdate, SortKey } from "../field/field-types.ts"
import type { Text } from "../i18n/locale.ts"
import type { CanAnswer, CanContext } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import type { HasMany } from "./relations.ts"
import type { DetailOptions, Path, ResourceOptions as Declared } from "./resource-types.ts"
import type { ResourceSummaryOptions } from "./resource-summary.ts"

/** Per verb: `true`, off, off with a reason, or `Hidden`; a function gets the row for a verb about one. */
export type ResourceCan<T> = {
  readonly [V in ResourceAction]?:
    | Exclude<CanAnswer, undefined>
    | ((context: CanContext & { readonly row: T | undefined }) => CanAnswer)
}

/** What works out the `computed` fields, each under its key, from the loaded row. */
export type ComputedValues<T, Fs> = {
  readonly [K in keyof Fs]?: K extends ComputedKey<Fs>
    ? (row: T) => FieldValue<Fs[K]>
    : "Say `computed: true` in this field: its value comes from the row"
}

/** The rules that read several fields, or the record being edited (`undefined` in a create); each answer by its field. */
export type FormCheck<T, Values> = (
  values: Values,
  context: { readonly row: T | undefined },
) => { readonly [K in keyof Values]?: Text | undefined } | undefined

/** What a form's rule about one field is asked with: `locked: { fee: (_values, { has }) => !has(…) }`. */
export type FormContext<T> = CanContext & { readonly row: T | undefined; readonly session: Session | undefined }

/** The sentences a resource's screens say, over the catalog's; each gets the record. */
export type ResourceSentences<T> = {
  created?: (row: T) => Text
  saved?: (row: T) => Text
  /** "{title} deleted" by default. */
  removed?: (row: T) => Text
  /** A conflict's: this, else the backend's own, else the catalog's. */
  conflict?: (row: T, current: T | undefined) => Text
}

/** Fields under one legend, in the forms and the record: its `id` names it in the catalog. */
export type FieldsGroup<Fs, Id extends string = string> = {
  id: Id
  label?: Text
  description?: Text
  fields: readonly (keyof Fs & string)[]
}

type OptionsWhateverTheFields<T, Id, F, Key extends string> = Pick<
  Declared<T, Id, F, Key>,
  | "icon"
  | "description"
  | "searchable"
  | "states"
  | "routes"
  | "staleTime"
  | "refresh"
  | "concurrency"
  | "softDelete"
  | "audit"
  | "exportLimit"
  | "shortcuts"
  | "introspect"
  | "scope"
>

// Workaround: TypeScript types a function without parameters before it has read the fields, and keeps what it got:
// `never` until then lets `update: () => Promise.reject(error)` stand for any record.
type OnceKnown<Fs, T> = string extends keyof Fs ? never : T

type NeedsService<Problem extends string> = { readonly service: Problem }

type IsComparable<A, B> = [A] extends [B] ? true : [B] extends [A] ? true : false

// Spec: the keys both have whose values can't be the same: a number in the service, text in the field.
type Conflicts<Served, T> = {
  [K in keyof Served & keyof T]: IsComparable<NonNullable<Served[K]>, NonNullable<T[K]>> extends true
    ? never
    : NonNullable<Served[K] | T[K]> extends object
      ? never
      : K
}[keyof Served & keyof T]

// Spec: the keys of the rows whose values their fields don't take, and the ones a row leaves out.
type Mistaken<R, T> = {
  [K in keyof T]-?: R extends unknown ? (IsHeld<R, T, K> extends true ? never : K) : never
}[keyof T]

type IsHeld<R, T, K extends keyof T> = K extends keyof R
  ? R extends Pick<T, K>
    ? true
    : false
  : Record<never, never> extends Pick<T, K>
    ? true
    : false

type RowsFor<R, T> = [R] extends [never]
  ? unknown
  : [Mistaken<R, T>] extends [never]
    ? unknown
    : NeedsService<`A row's "${Mistaken<R, T> & string}" isn't what its field holds`>

/**
 * Asks a service declared apart for records like the fields': one that doesn't say its rows passes, and so do keys only
 * one of them has. One written in the definition is `never` here, and checked against the fields where it's written.
 */
export type ServesFields<Service, T> = [Service] extends [never]
  ? unknown
  : Service extends { readonly "~rows"?: infer R }
    ? RowsFor<NonNullable<R>, T>
    : Service extends { get(id: never, context: never): Promise<infer Served> }
      ? [Conflicts<Served, T>] extends [never]
        ? unknown
        : NeedsService<`The service's "${Conflicts<Served, T> & string}" holds another type than its field`>
      : NeedsService<"A service needs `list` and `get`: restService, memoryService or your own">

/**
 * What a record and its list are called. Without both, the key's words, in English: `purchase-orders` is "Purchase
 * order" and "Purchase orders".
 */
export type ResourceNames =
  | {
      /** Its singular, in the app's source language. */
      one: Text
      /** Its plural. */
      other: Text
    }
  | { one?: undefined; other?: undefined }

/** What `defineResource` takes after its key. */
export type DefineOptions<
  Fs extends Fields,
  Xs extends Fields,
  T,
  Id,
  F,
  Key extends string,
  Service,
  S,
  A,
  H extends PropertyKey = never,
  IdKey extends PropertyKey = "id",
  Group extends string = string,
  Tab extends string = string,
  Section extends string = string,
  Related extends string = string,
  Stat extends Path<S> = Path<S>,
> = OptionsWhateverTheFields<T, Id, F, Key> &
  ResourceNames & {
    /** Each declared once, in the order the list, the forms and the record show them. */
    fields: Fs
    /** What each field that says `computed: true` shows of the loaded row: `{ balance: (row) => row.total - row.paid }`. */
    computed?: ComputedValues<T, Fs>
    /** Filters that aren't fields: "In stock only", a customer's id. Each is a field function too. */
    filters?: Xs
    /** Reads and writes the records the fields say: one written here takes its parameters from them. */
    service:
      | NoInfer<ResourceService<OnceKnown<Fs, T>, Id, F, FieldsCreate<Fs, H, IdKey>, FieldsUpdate<Fs, IdKey>>>
      | Service
    /** The record's name in lists, links and notices. */
    title: (row: T) => string
    /** The record page's heading when it isn't the title: "Order SO-10240". */
    heading?: (row: T) => Text
    /** Per verb; all allowed by default, as far as the service writes. */
    can?: ResourceCan<T>
    /** Any field the server sorts by, also one whose column offers no sort: only `sortable` adds that. */
    defaultSort?: readonly { readonly field: SortKey<Fs> & string; readonly direction: SortDirection }[]
    check?: FormCheck<T, FieldsForm<Fs, H>>
    /** Leaves a field out of the form as its values change: `{ paid_on: (values) => values.status !== "paid" }`. */
    hidden?: {
      readonly [K in keyof Fs]?: (values: Partial<FieldsForm<Fs>>, context: FormContext<T>) => boolean
    } & HidesNothing<Fs, H>
    /** Shows a field in the form without letting it change. */
    locked?: { readonly [K in keyof Fs]?: (values: Partial<FieldsForm<Fs>>, context: FormContext<T>) => boolean }
    groups?: readonly FieldsGroup<Fs, Group>[]
    /** What its record page adds after the fields and beside them: tabs, sections. */
    detail?: DetailOptions<T, Tab, Section>
    messages?: ResourceSentences<T>
    /** What a new record's form opens with. */
    defaults?: Partial<FieldsForm<Fs>>
    /** The form's submit buttons: "Create {one}" and "Save changes" by default. */
    submit?: { readonly create?: Text; readonly update?: Text }
    idempotency?: { readonly create?: Idempotency; readonly update?: Idempotency; readonly remove?: Idempotency }
    /** How the list's changes reach the browser's history: `ListHistory.push` by default, so Back undoes one. */
    history?: ListHistory
    /** Other resources whose records point at this one, listed on its record page or edited in its form: `hasMany`. */
    related?: { readonly [K in Related]: HasMany }
    summary?: ResourceSummaryOptions<S, Stat>
    /** What its record page, row menus, palette and agents offer; a function when they name the resource in turn. */
    actions?: A
  }

/** The bodies a resource sends, from its fields. */
export type Bodies<Fs, H extends PropertyKey = never> = { create: FieldsCreate<Fs, H>; update: FieldsUpdate<Fs> }
