import type { Recurrence, SeriesFieldOptions } from "../recurrence/recurrence.ts"
import type { Text } from "../i18n/locale.ts"
import type { OptionDef, OptionsLoader } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { Upload } from "../upload/upload.ts"
import type { Values } from "../values/values.ts"
import {
  FieldType,
  type ChoiceControl,
  type ChoiceLook,
  type FlagControl,
  type ImageLook,
  type Loaded,
  type MoneyUnits,
  type TextFormat,
} from "./field-constants.ts"
import { choiceRules } from "./types/choice-rules.ts"
import { dateRules, datetimeRules, timeRules } from "./types/date-rules.ts"
import { moneyRules } from "./types/money-rules.ts"
import { numberRules } from "./types/number-rules.ts"
import { colorRules, durationRules, flagRules, recurrenceRules, tagsRules } from "./types/plain-rules.ts"
import { textRules } from "./types/text-rules.ts"
import { bareField, type Field, type FieldOptions, type NoUi } from "./field.ts"

/** The field beside this one it must equal, and what it says when it doesn't: the catalog's `issues.mismatch` by default. */
export type Matches = string | { readonly field: string; readonly message: Text }

export type TextOptions = FieldOptions<string> & {
  format?: TextFormat
  minLength?: number
  maxLength?: number
  /** `false` sends the spaces at its ends too, which a text leaves out and a password never does. */
  trim?: boolean
  /** Typed twice: it must equal the field named, and it's never sent. `matches: "password"`. */
  matches?: Matches
}

export type NumberOptions = FieldOptions<number> & {
  min?: number
  max?: number
  integer?: boolean
  /** Its multiples only; the arrows move by it. */
  step?: number
}

export type MoneyOptions = FieldOptions<number> & {
  /** Over the app's `money.units`. */
  units?: MoneyUnits
  /** An ISO 4217 code, over the app's `money.currency`. */
  currency?: string
  /**
   * The field with the row's currency: `"currency"`, a line's in its own record, else in the one it's in. Through a
   * relation, `"invoice.currency"`, the related record's.
   */
  currencyField?: string
  min?: number
  max?: number
  /** Its multiples only, in the units it's stored in: 500 for steps of 5 €. */
  step?: number
}

export type DateOptions = FieldOptions<string> & { min?: string; max?: string }

export type DatetimeOptions = DateOptions & {
  /** Reads as the time since: "3 hours ago". */
  relative?: boolean
}

/** How many a list holds. `required` only says a create sends it, also empty: `min: 1` asks for one. */
export type ListLimits = { min?: number; max?: number }

export type TagsOptions = FieldOptions<readonly string[]> &
  ListLimits & {
    /** The tags offered: a list, or its loader. */
    suggestions?: readonly OptionDef[] | OptionsLoader<string>
  }

export type RecurrenceOptions = FieldOptions<Recurrence> & {
  /** The field with the series' first day, and how a retry skips the taken dates. */
  series?: SeriesFieldOptions
}

/** What a choice picks from: a `defineValues`, a list only the app knows, or a loader of the backend's. */
export type Choices<V extends string | number> = Values<V & string> | readonly ChoiceOption<V>[] | OptionsLoader<V>

/** One choice of a list: what the record holds, a number where the backend's is one, and its words. */
export type ChoiceOption<V extends string | number = string | number> = { readonly value: V; readonly label: Text }

export type ChoiceOptions<V extends string | number> = FieldOptions<V> &
  ListLimits & {
    look?: ChoiceLook
    control?: ChoiceControl
    /** Several at once: the record holds a list. */
    multiple?: boolean
    /** The values a form offers; the record and the filter keep them all. */
    offered?: readonly V[]
  }

export type FlagOptions = FieldOptions<boolean> & { control?: FlagControl }

export type FileOptions<Ref> = FieldOptions<Ref> &
  ListLimits & {
    /** Where its bytes go: the record keeps the reference the upload answers with. */
    upload?: Upload<Ref>
    multiple?: boolean
  }

export type ImageOptions<Ref> = FileOptions<Ref> & {
  look?: ImageLook
  /** The field of the same record with the image's text alternative. */
  altField?: string
}

/** `V`, or `null` too for a `nullable` field. */
export type Nullable<V, O> = O extends { nullable: true } ? V | null : V

/** A field's value in the record: a list for `multiple`, and `undefined` too for one only the record's read has. */
export type Stored<V, O> = O extends { loaded: typeof Loaded.detail }
  ? Nullable<Listed<V, O>, O> | undefined
  : Nullable<Listed<V, O>, O>

/** A field's value in a body. */
export type Written<V, O> = Nullable<Listed<V, O>, O>

type Listed<V, O> = O extends { multiple: true } ? V[] : V

type Bare<K extends FieldType, V, O> = Field<K, Stored<V, O>, Written<V, O>, O, NoUi>

/** Text; `format` says which: an email, several lines, Markdown… */
export function textField<const O extends TextOptions>(options?: O): Bare<typeof FieldType.text, string, O> {
  const given = options?.matches === undefined ? options : withPart(options, { transient: true })
  return bareField(FieldType.text, given, textRules)
}

/** A number that isn't money. */
export function numberField<const O extends NumberOptions>(options?: O): Bare<typeof FieldType.number, number, O> {
  return bareField(FieldType.number, options, numberRules)
}

/** Money, in the units and the currency the app's `money` says. */
export function moneyField<const O extends MoneyOptions>(options?: O): Bare<typeof FieldType.money, number, O> {
  return bareField(FieldType.money, options, moneyRules)
}

/** An ISO date, `2026-12-22`. */
export function dateField<const O extends DateOptions>(options?: O): Bare<typeof FieldType.date, string, O> {
  return bareField(FieldType.date, options, dateRules)
}

/** An ISO instant, shown in the reader's time zone. */
export function datetimeField<const O extends DatetimeOptions>(
  options?: O,
): Bare<typeof FieldType.datetime, string, O> {
  return bareField(FieldType.datetime, options, datetimeRules)
}

/** A time of day, `09:30`. */
export function timeField<const O extends DateOptions>(options?: O): Bare<typeof FieldType.time, string, O> {
  return bareField(FieldType.time, options, timeRules)
}

/** An ISO 8601 duration, `PT1H30M`. */
export function durationField<const O extends FieldOptions<string>>(
  options?: O,
): Bare<typeof FieldType.duration, string, O> {
  return bareField(FieldType.duration, options, durationRules)
}

/** A colour, `#0a7cff`. */
export function colorField<const O extends FieldOptions<string>>(options?: O): Bare<typeof FieldType.color, string, O> {
  return bareField(FieldType.color, options, colorRules)
}

/** Free words, a list of them. For several of an enum, `choiceField(values, { multiple: true })`. */
export function tagsField<const O extends TagsOptions>(options?: O): Bare<typeof FieldType.tags, string[], O> {
  return bareField(FieldType.tags, options, tagsRules)
}

/** How often something repeats, and until when: `{ frequency: Frequency.weekly, count: 10 }`. */
export function recurrenceField<const O extends RecurrenceOptions>(
  options?: O,
): Bare<typeof FieldType.recurrence, Recurrence, O> {
  return bareField(FieldType.recurrence, options, recurrenceRules)
}

/** One of a `defineValues`: its labels, tones and order serve the cell, the control and the filter. */
export function choiceField<V extends string | number = string, const O extends ChoiceOptions<V> = ChoiceOptions<V>>(
  values: Choices<V>,
  options?: O,
): Field<typeof FieldType.choice, Stored<V, O>, Written<V, O>, O & { readonly values: Choices<V> }, NoUi> {
  return bareField(FieldType.choice, withPart(options, { values }), choiceRules)
}

/** Yes or no. */
export function flagField<const O extends FlagOptions>(options?: O): Bare<typeof FieldType.flag, boolean, O> {
  return bareField(FieldType.flag, options, flagRules)
}

/** A stored file: the record holds its reference, never its bytes. */
export function fileField<Ref = string, const O extends FileOptions<Ref> = FileOptions<Ref>>(
  options?: O & { readonly upload?: Upload<Ref> },
): Bare<typeof FieldType.file, Ref, O> {
  return bareField(FieldType.file, options)
}

/** A stored image, shown as a thumbnail or an avatar. */
export function imageField<Ref = string, const O extends ImageOptions<Ref> = ImageOptions<Ref>>(
  options?: O & { readonly upload?: Upload<Ref> },
): Bare<typeof FieldType.image, Ref, O> {
  return bareField(FieldType.image, options)
}

/** What `data` says of itself: read, and in no column, form or input. */
export type DataOptions<V> = {
  /** What checks it; without one it's typed and unchecked. */
  readonly schema?: StandardSchema<unknown, V>
  readonly readOnly: true
  readonly column: false
  readonly form: false
}

type DataTakesNothing =
  "data is never shown and takes no options: for a field some people see, use the function of what it holds (text, number, money, choice, relation, lines, group…), which takes `can`"

/**
 * A value the app reads and never shows: a version, a currency, the backend's reasons. `data<Reasons>()` says its type
 * and checks nothing while the app runs: the value is what the backend sent, and the contract and the OpenAPI document
 * say it's unknown. `data(schema)` checks it, with a schema of the app's library. It has no component, so there's one
 * function, exported from here and from the registry's fields.
 */
export function data<V = unknown>(
  schema?: StandardSchema<unknown, V>,
  _options?: DataTakesNothing,
): Field<typeof FieldType.data, V, never, DataOptions<V>, { cell: undefined; control: undefined; "~kit": true }> {
  const options = { ...(schema === undefined ? {} : { schema }), readOnly: true, column: false, form: false } as const
  return {
    ...bareField<typeof FieldType.data, V, never, DataOptions<V>>(FieldType.data, options),
    ui: { cell: undefined, control: undefined, "~kit": true },
  }
}

/** A field's options with the part its first argument gave. */
export function withPart<O extends object, Part extends object>(options: O | undefined, part: Part): O & Part {
  return Object.assign({}, options, part)
}
