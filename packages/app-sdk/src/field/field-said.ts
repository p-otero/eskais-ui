import type { ChoiceOption, Matches } from "./field-functions.ts"
import { isFunction, isString } from "../core/guards.ts"
import type { CreateMode, RelationDenied } from "../core/constants.ts"
import type { LinesLayout, LinesTotal } from "../forms/lines.ts"
import type { Text } from "../i18n/locale.ts"
import type { SeriesFieldOptions } from "../recurrence/recurrence.ts"
import type { AnyResource, OptionDef, OptionsLoader } from "../resource/resource-types.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { Upload } from "../upload/upload.ts"
import { isValues, type AnyValues } from "../values/values.ts"
import {
  Column,
  FieldType,
  TextFormat,
  type ChoiceControl,
  type ChoiceLook,
  type FlagControl,
  type ImageLook,
  type MoneyUnits,
} from "./field-constants.ts"
import type { ChildContext } from "./field-children.ts"
import type { AnyField, ColumnOptions, FieldOptions, Fields, FilterOptions, FormOptions } from "./field.ts"

// Workaround: read off a method, as `ActionCheck`, so a rule over any fields fits.
type ChildRuleSaid = { rule(values: unknown, context: ChildContext): boolean }["rule"]
type ChildRulesSaid = Readonly<Record<string, ChildRuleSaid | undefined>>

type ChildWork = { work(values: unknown): unknown }["work"]

/** Every option some field function takes, read without its type. */
export type FieldSaid = Omit<FieldOptions<unknown>, "computed" | "validate" | "display" | "schema"> & {
  validate?(value: unknown): Text | false | undefined
  display?(value: unknown, row: unknown): Text
  readonly schema?: StandardSchema
  readonly format?: TextFormat
  readonly matches?: Matches
  readonly minLength?: number
  readonly maxLength?: number
  readonly trim?: boolean
  readonly min?: number | string
  readonly max?: number | string
  readonly integer?: boolean
  readonly step?: number
  readonly units?: MoneyUnits
  readonly currency?: string
  readonly currencyField?: string
  readonly relative?: boolean
  readonly suggestions?: readonly OptionDef[] | OptionsLoader
  readonly series?: SeriesFieldOptions
  readonly values?: AnyValues | readonly ChoiceOption[] | OptionsLoader
  readonly look?: ChoiceLook | ImageLook
  readonly control?: ChoiceControl | FlagControl
  readonly multiple?: boolean
  readonly offered?: readonly (string | number)[]
  readonly upload?: Upload<unknown>
  readonly altField?: string
  readonly fields?: Fields
  /** `true` for a field worked out from its record; each child's function for lines or a group. */
  readonly computed?: true | Readonly<Record<string, ChildWork | undefined>>
  readonly hidden?: ChildRulesSaid
  readonly locked?: ChildRulesSaid
  readonly total?: LinesTotal
  readonly layout?: LinesLayout
  resource?(): AnyResource
  readonly show?: string
  readonly input?: string
  readonly load?: boolean
  readonly create?: boolean | CreateMode
  readonly denied?: RelationDenied
  readonly carries?: StandardSchema
  readonly columns?: readonly string[]
}

export function saidOf(field: AnyField): FieldSaid {
  return field.options
}

/** Whether the app only reads it: it's in no column, form or record page. */
export const isData = (field: AnyField): boolean => field.type === FieldType.data

/** Whether it's `data` with a type alone, which nothing checks and nothing describes. */
export const isUnchecked = (field: AnyField): boolean => isData(field) && saidOf(field).schema === undefined

/**
 * The paths of the `data` a definition holds, its lines' and groups' too (`lines.cost`), which no surface shows. Not the
 * record's id (`idKey`), which names it in its page's address and to an agent.
 */
export const dataPathsOf = (fields: Fields, idKey = "id", under = ""): string[] =>
  Object.entries(fields).flatMap(([key, field]) => {
    if (isData(field)) return key === (under === "" ? idKey : "id") ? [] : [`${under}${key}`]
    return dataPathsOf(saidOf(field).fields ?? {}, idKey, `${under}${key}.`)
  })

/** The key a body and a filter use: a relation's `input`, else the field's own. */
export const inputKeyOf = (key: string, field: AnyField): string => saidOf(field).input ?? key

/** Whether the definition's `computed` works it out from the row. */
export const isComputed = (field: AnyField): boolean => saidOf(field).computed === true

/** What works out a line's or a group's `computed` child from its values. */
export const childComputed = (parent: AnyField, key: string): ChildWork | undefined => {
  const { computed } = saidOf(parent)
  return computed === undefined || computed === true ? undefined : computed[key]
}

export const isWritten = (field: AnyField): boolean =>
  !isData(field) && !isComputed(field) && saidOf(field).readOnly !== true

/** Whether it's stored: a transient one is only in the form, and a computed one only in the list and the record's page. */
export const isStored = (field: AnyField): boolean => saidOf(field).transient !== true && !isComputed(field)

/** Whether a column can show it: what's stored, and what's worked out from it. */
export const isListed = (field: AnyField): boolean => !isData(field) && (isStored(field) || isComputed(field))

/** Whether the record's page can show it: never a password, whose value nobody reads back. */
export const isReadable = (field: AnyField): boolean => isListed(field) && saidOf(field).format !== TextFormat.password

export function columnOptions({ column }: FieldSaid): ColumnOptions {
  if (column === Column.optional) return { optional: true }
  return typeof column === "object" ? column : {}
}

export function formOptions({ form }: FieldSaid): FormOptions {
  return typeof form === "object" ? form : {}
}

/** What its filter says; `undefined` for a field that doesn't filter. */
export function filterOptions({ filter }: FieldSaid): FilterOptions | undefined {
  if (filter === undefined || filter === false) return undefined
  if (filter === true) return {}
  return isString(filter) ? { by: filter } : filter
}

/** The values of a `defineValues`, or `undefined` for a list or a loader. */
export function valuesIn({ values }: FieldSaid): AnyValues | undefined {
  return isValues(values) ? values : undefined
}

/**
 * The paths its currency reads through a relation (`"invoice.currency"`), its children's too where they aren't theirs:
 * whoever reads the record asks for them.
 */
export function currencyPaths(field: AnyField): string[] {
  const { currencyField, fields = {} } = saidOf(field)
  if (currencyField !== undefined) return currencyField.includes(".") ? [currencyField] : []
  return Object.values(fields)
    .flatMap(currencyPaths)
    .filter((path) => !((path.split(".")[0] ?? path) in fields))
}

/** The choices of a list only the app knows. */
export function listIn({ values, suggestions }: FieldSaid): readonly ChoiceOption[] | undefined {
  const given = values ?? suggestions
  return given === undefined || isFunction(given) || isValues(given) ? undefined : given
}

/** Whether its list's values are numbers, which its control and its column offer as their text. */
export const choosesNumbers = (field: AnyField): boolean => typeof listIn(saidOf(field))?.[0]?.value === "number"

/** The loader of the backend's choices. */
export function loaderIn({ values, suggestions }: FieldSaid): OptionsLoader | undefined {
  const given = values ?? suggestions
  return isFunction(given) ? given : undefined
}

export const holdsList = (field: AnyField): boolean =>
  saidOf(field).multiple === true || field.type === FieldType.tags || field.type === FieldType.lines

const byRange: ReadonlySet<FieldType> = new Set([FieldType.number, FieldType.money, FieldType.date, FieldType.datetime])

/** Whether it filters from one value to another. */
export const isRange = (field: AnyField): boolean => byRange.has(field.type)
