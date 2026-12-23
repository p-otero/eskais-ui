import { installBodyTools, type BodyTools } from "./body-of.ts"
import { askedFields, askedValues } from "./asked-values.ts"
import { inputSchema } from "./field-schema.ts"
import { requiredText } from "./field-issues.ts"
import { installRules, type TypeRules } from "./field-rules.ts"
import { assumeType } from "../core/assume.ts"
import type { FieldSaid } from "./field-said.ts"
import type { Align, MobileSlot } from "../core/constants.ts"
import type { Text } from "../i18n/locale.ts"
import type { FieldCan } from "../permissions/permissions.ts"
import type { OptionDef } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { Column, FieldType, Filter, Loaded, Stage } from "./field-constants.ts"

/** How a field's column reads in a list, past what its type and its label say. */
export type ColumnOptions = {
  /** Off until the person turns it on from the columns menu, as `Column.optional`. */
  optional?: boolean
  width?: string
  align?: Align
  /** Its place in a list's card on a narrow screen; `false` leaves it out there. */
  mobile?: MobileSlot | false
  /** `true` links the value to the row's own page; `false` takes a relation's or the title's link away. */
  link?: boolean
  /** Edited in place, with the form's control. */
  editable?: boolean
  /** What an empty value reads as: "Unassigned". The catalog's "not set" by default. */
  empty?: Text
}

/** How a field filters, when `true` or a `Filter` doesn't say it all. */
export type FilterOptions = {
  by?: Filter
  /** The choice that clears it: "All statuses". */
  allLabel?: Text
  /** Choices before the values, for what the backend reads as a word: Me and Unassigned. */
  tokens?: readonly OptionDef[]
  /** What the list opens filtered by. */
  initial?: unknown
}

/** How a field sits in a form. */
export type FormOptions = { colSpan?: 1 | 2 }

/** What every field function takes. */
export type FieldOptions<V> = {
  /** In the app's source language; `translate` words it in another. */
  label?: Text
  description?: Text
  placeholder?: Text
  /** A create must give it, and a form won't save it empty. */
  required?: boolean
  /** Read, never written: shown in the list and the record, left out of the forms and the inputs. */
  readOnly?: boolean
  /** Written only in a create, or only in an edit. */
  only?: Stage
  /** `true` sorts by it on the server; a string is the server's name for that sort (`"created"`). */
  sortable?: boolean | string
  /** `true` filters by its value, a number, money or a date from one to another; `Filter.multiple` by several. */
  filter?: boolean | Filter | FilterOptions
  /** `false` leaves it out of the list, not of the record or the forms; `Column.optional` starts it off. */
  column?: boolean | Column | ColumnOptions
  /** `false` leaves it out of the forms. */
  form?: boolean | FormOptions
  /** The value can be `null`: an unassigned owner. */
  nullable?: boolean
  /** `Loaded.detail`: the list's rows lack it and the record's own read has it. */
  loaded?: Loaded
  /**
   * Who sees it, in the list, the record, the forms, the files and what an agent reads: `({ has }) => has(…) || Hidden`.
   * Someone who sees it and can't change it is the definition's `locked`, or `readOnly: true`.
   */
  can?: FieldCan
  /** A rule over the value alone. One that reads the row or other fields is the definition's `check`. */
  validate?: (value: V) => Text | false | undefined
  /** A check of the app's schema library, for what no option says: `z.string().check(z.regex(…))`. */
  schema?: StandardSchema<unknown, V>
  /**
   * The text shown in place of the value: `(name) => name || "—"`. The row comes second, with the fields of it that
   * you say: `(name, row: { email: string }) => name || row.email`. The definition checks the row has them.
   */
  display?: (value: V, row: never) => Text
  /** Only in the form, checked and never sent. It's in no record and no body. */
  transient?: boolean
  /**
   * Worked out from the loaded row by the definition's `computed`, under the same key: a column where it's written,
   * exported, in no form and no body. `sortable: true` sorts the loaded page; a string, the server.
   */
  computed?: true
}

/**
 * The `ui` of a field straight from `@eskais/app-sdk`, which has logic and no component. It names the fix, so a table
 * or a form given one says it in the compiler's message.
 */
export type NoUi = {
  readonly cell: unknown
  readonly control: unknown
  readonly "~kit": "Import the field from @/components/ui/fields: it brings its cell, control and filter"
}

/** A field's components, as the registry gives them. App SDK only carries them: their types are the registry's. */
export type FieldUi = {
  readonly cell: unknown
  readonly control: unknown
  readonly filter?: unknown
  readonly "~kit": true
}

/**
 * One field, declared once: its value `V` in the record, its value `In` in a create or an edit, its options `O`, kept
 * literally so the list, the forms and the filter are typed from them, and its components `U`.
 */
export type Field<K extends FieldType = FieldType, V = unknown, In = V, O = unknown, U = FieldUi | NoUi> = {
  readonly type: K
  readonly options: O
  readonly ui: U
  /** Carried by type only. */
  readonly "~types": { readonly value: V; readonly input: In }
}

/** Any field, with components or without. */
export type AnyField = Field<FieldType, unknown, unknown, FieldSaid, unknown>

/** A field with its components: what a table, a record, a form and a filter bar take. */
export type ShownField = Field<FieldType, unknown, unknown, FieldSaid, FieldUi>

/** Fields by their key in the record. */
export type Fields = Readonly<Record<string, AnyField>>

/** Fields that all have their components. */
export type ShownFields = Readonly<Record<string, ShownField>>

/** A field's value in the record. */
export type FieldValue<F> = F extends { readonly "~types": { readonly value: infer V } } ? V : never

/** A field's value in a create or an edit; `never` for one that is only read. */
export type FieldInput<F> = F extends { readonly "~types": { readonly input: infer In } } ? In : never

const bodyTools: BodyTools = {
  schema: inputSchema,
  fields: askedFields,
  asked: askedValues,
  required: requiredText,
}

const noUi: NoUi = {
  cell: undefined,
  control: undefined,
  "~kit": "Import the field from @/components/ui/fields: it brings its cell, control and filter",
}

/** A field function's answer, without components; `rules` check its type's values, when it has its own. */
export function bareField<const K extends FieldType, V, In, O>(
  type: K,
  options: O | undefined,
  rules?: TypeRules,
): Field<K, V, In, O, NoUi> {
  installBodyTools(bodyTools)
  if (rules !== undefined) installRules(type, rules)
  // Workaround: `~types` carries the value's types and never exists; options left out are the empty ones.
  return assumeType<Field<K, V, In, O, NoUi>>({ type, options: options ?? {}, ui: noUi })
}

type Components = { readonly cell: unknown; readonly control: unknown; readonly filter?: unknown }

type NoOtherPart<Ui> = { readonly [K in Exclude<keyof Ui, keyof Components>]: never }

/**
 * A field function with its components, in one module per type:
 * `export const money = withUi(moneyField, { cell: MoneyCell, control: MoneyControl, filter: MoneyFilter })`.
 *
 * Over one that has them, it changes only those it names: `withUi(money, { cell: Margin })` keeps the control and the
 * filter of the registry's `money`.
 */
export function withUi<A extends unknown[], K extends FieldType, V, In, O, const Ui extends Components>(
  field: (...args: A) => Field<K, V, In, O, NoUi>,
  ui: Ui & NoOtherPart<Ui>,
): (...args: A) => Field<K, V, In, O, Ui & { readonly "~kit": true }>
export function withUi<
  A extends unknown[],
  K extends FieldType,
  V,
  In,
  O,
  U extends FieldUi,
  const Ui extends Partial<Components>,
>(
  field: (...args: A) => Field<K, V, In, O, U>,
  ui: Ui & NoOtherPart<Ui>,
): (...args: A) => Field<K, V, In, O, Omit<U, keyof Ui> & Ui & { readonly "~kit": true }>
export function withUi(field: (...args: unknown[]) => AnyField, ui: Partial<Components>) {
  // Perf: one object per function's own, so the fields it makes share their components.
  const shown = new WeakMap<object, FieldUi>()
  return (...args: unknown[]) => {
    const made = field(...args)
    const own = hasUi(made.ui) ? made.ui : noUi
    const known = shown.get(own) ?? { ...own, ...ui, "~kit": true as const }
    shown.set(own, known)
    return { ...made, ui: known }
  }
}

/** Whether `value` is a field some function made. */
export function hasUi(ui: unknown): ui is FieldUi {
  return typeof ui === "object" && ui !== null && "~kit" in ui && ui["~kit"] === true
}
