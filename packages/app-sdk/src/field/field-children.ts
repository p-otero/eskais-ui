import type { LinesLayout, LinesTotal } from "../forms/lines.ts"
import { installRelationSupport } from "../resource/relations.ts"
import type { CanContext } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import { FieldType } from "./field-constants.ts"
import { childrenRules } from "./types/children-rules.ts"
import { bareField, type Field, type FieldOptions, type Fields, type NoUi } from "./field.ts"
import type { ComputedValues } from "../resource/define-options.ts"
import type { FieldsCreate, FieldsRow } from "./field-types.ts"
import { withPart, type ListLimits, type Stored, type Written } from "./field-functions.ts"

/** One line of a record, or its group, from its fields. */
export type ChildRow<Fs> = FieldsRow<Fs>

type Flat<T> = { [K in keyof T]: T[K] }

/** What a create or an edit sends of a line or a group: a field that isn't `required`, or that a rule can hide, can be left out. */
export type ChildInput<Fs, H extends PropertyKey = never> = Flat<FieldsCreate<Fs, H, never>>

type HiddenIn<O> = O extends { readonly hidden: infer Said } ? keyof Said : never

/** What a rule of a line's or a group's field is asked besides its own values. */
export type ChildContext = {
  /** The values of the form it's in as they are now, over the saved record. */
  readonly record: Readonly<Record<string, unknown>>
  readonly session: Session | undefined
} & CanContext

type ChildRule<Fs> = (values: Partial<ChildInput<Fs>>, context: ChildContext) => boolean

/** The rules of a line's or a group's fields, as a resource's own `hidden` and `locked` say its fields'. */
export type ChildRules<Fs> = {
  /** Leaves a field out as the values change: `{ reason: (line) => line.discount === 0 }`. */
  readonly hidden?: { readonly [K in keyof Fs]?: ChildRule<Fs> }
  /** Shows a field without letting it change: `{ price: (line, { record }) => record.status === "paid" }`. */
  readonly locked?: { readonly [K in keyof Fs]?: ChildRule<Fs> }
}

/** What works out the children that say `computed: true`: `{ total: (line) => line.quantity * line.price }`. */
export type ChildComputed<Fs> = {
  /** Each is in the record's page and the exports, and in no form, body or row. */
  readonly computed?: ComputedValues<ChildRow<Fs>, Fs>
}

type NamedIn<Said, Fs> = { readonly [K in Exclude<keyof Said, keyof Fs>]: never }

/** Spec: a rule for a field that isn't there fails, which an inferred option's type wouldn't check. */
type RulesOf<O, Fs> = (O extends { readonly hidden: infer Said } ? { readonly hidden: NamedIn<Said, Fs> } : unknown) &
  (O extends { readonly locked: infer Said } ? { readonly locked: NamedIn<Said, Fs> } : unknown) &
  (O extends { readonly computed: infer Said } ? { readonly computed: NamedIn<Said, Fs> } : unknown)

export type LinesOptions = Omit<FieldOptions<readonly Readonly<Record<string, unknown>>[]>, "computed"> &
  ListLimits & {
    /** A running total under them. */
    total?: LinesTotal
    /** `LinesLayout.table` by default, `groups` (a group of labelled fields per line) on a narrow screen. */
    layout?: LinesLayout
  }

/** A record's own lines: an order's. Each line's fields are field functions, as the record's are. */
export function linesField<const Fs extends Fields, const O extends LinesOptions>(
  fields: Fs,
  options?: O & ChildRules<Fs> & ChildComputed<Fs> & RulesOf<O, Fs>,
): Field<
  typeof FieldType.lines,
  Stored<ChildRow<Fs>[], O>,
  Written<ChildInput<Fs, HiddenIn<O>>[], O>,
  O & { readonly fields: Fs },
  NoUi
> {
  installRelationSupport()
  return bareField(FieldType.lines, withPart(options, { fields }), childrenRules)
}

export type GroupOptions = Omit<FieldOptions<Readonly<Record<string, unknown>>>, "computed">

/** A record inside the record: an address. Its fields are field functions, as the record's are. */
export function groupField<const Fs extends Fields, const O extends GroupOptions>(
  fields: Fs,
  options?: O & ChildRules<Fs> & ChildComputed<Fs> & RulesOf<O, Fs>,
): Field<
  typeof FieldType.group,
  Stored<ChildRow<Fs>, O>,
  Written<ChildInput<Fs, HiddenIn<O>>, O>,
  O & { readonly fields: Fs },
  NoUi
> {
  installRelationSupport()
  return bareField(FieldType.group, withPart(options, { fields }), childrenRules)
}
