import { ColumnKind, FormStage, ValueType } from "../core/constants.ts"
import { isNumber, isRecord } from "../core/guards.ts"
import { ownText } from "../i18n/current-locale.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import type { Formatter } from "../i18n/fmt.ts"
import type { Locale } from "../i18n/locale.ts"
import { amountText } from "../money/amount-text.ts"
import { appMoney } from "../money/app-money.ts"
import {
  currencyDigits,
  currencyOf,
  fromMinorUnits,
  isCurrencyUnknown,
  maxMinorUnits,
  shownAmount,
  storedAmount,
  toMinorUnits,
  typedAmount,
  type Amount,
} from "../money/amount.ts"
import { valueAt } from "../services/memory-query.ts"
import type { AnyResource, ResolvedFilter } from "./resource-types.ts"
import type { StandardIssue, StandardResult, StandardSchema } from "./schema.ts"
import { issuePath } from "./schema.ts"
import { namesRecord, valuesOver } from "./values-over.ts"

const english = { issues: issuesEn }

/** What `shownValues` and `storedValues` read of a field or a column: its key, its money and its children's. */
export type AmountField = Amount & { readonly key: string; readonly fields?: readonly AmountField[] | undefined }

type Values = Readonly<Record<string, unknown>>

type Change = (amount: Amount, value: unknown, row: unknown, record: unknown) => unknown

const amountsWhere = (fields: readonly AmountField[], holds: (field: AmountField) => boolean): AmountField[] =>
  fields.flatMap((field) => {
    if (holds(field)) return [field]
    const children = field.fields ? amountsWhere(field.fields, holds) : []
    return children.length > 0 ? [{ key: field.key, fields: children }] : []
  })

/** The fields that hold amounts in minor units, theirs or their children's. */
export const inMinorUnits = (fields: readonly AmountField[]): AmountField[] =>
  amountsWhere(fields, (field) => field.minorUnits === true)

/** The fields that hold money in either unit, theirs or their children's. */
export const moneyIn = (fields: readonly AmountField[]): AmountField[] =>
  amountsWhere(fields, (field) => field.minorUnits === true || field.currency !== undefined)

function changeAt(row: Values, path: readonly string[], change: (value: unknown) => unknown): Values {
  const [head = "", ...rest] = path
  if (!(head in row)) return row
  const value = row[head]
  if (rest.length === 0) return { ...row, [head]: change(value) }
  return isRecord(value) ? { ...row, [head]: changeAt(value, rest, change) } : row
}

function changed(
  fields: readonly AmountField[],
  values: Values,
  row: unknown,
  record: unknown,
  change: Change,
): Values {
  return fields.reduce((result, field) => {
    const path = field.key.split(".")
    const children = field.fields
    if (!children) return changeAt(result, path, (value) => change(field, value, row, record))
    const child = (value: unknown) => (isRecord(value) ? changed(children, value, value, row, change) : value)
    return changeAt(result, path, (value) => (Array.isArray(value) ? value.map(child) : child(value)))
  }, values)
}

/**
 * A copy of `values` with its amounts in minor units as people see them, in each `fields`' currency: what an agent
 * reads of a record. `record` is the saved record under values that are only part of it, for a currency they leave out.
 */
export function shownValues(fields: readonly AmountField[], values: Values, record?: unknown): Values {
  const base = valuesOver(values, record)
  return changed(inMinorUnits(fields), values, base, base, shownAmount)
}

/** `storedValues` the other way round: what a person or a file wrote, whether or not its currency is known. */
export function typedValues(fields: readonly AmountField[], values: Values, record?: unknown): Values {
  const base = valuesOver(values, record)
  return changed(inMinorUnits(fields), values, base, base, typedAmount)
}

/** Amounts as people and agents give them, as the record stores them. */
export function storedValues(fields: readonly AmountField[], values: Values, record?: unknown): Values {
  const base = valuesOver(values, record)
  return changed(inMinorUnits(fields), values, base, base, storedAmount)
}

type AmountSource = Pick<AnyResource, "formFields" | "columns" | "recordColumns" | "embeddedColumns" | "relations">

const known = new WeakMap<AmountSource, readonly AmountField[]>()

/** Every amount in minor units a resource declares: its columns, its fields and its relations' lines. */
export function amountFieldsOf(resource: AmountSource): readonly AmountField[] {
  const found = known.get(resource)
  if (found) return found
  const byKey = new Map<string, AmountField>()
  const add = (field: AmountField) => {
    const before = byKey.get(field.key)
    if (!before?.fields || !field.fields) {
      if (!before) byKey.set(field.key, field)
      return
    }
    const children = new Set(before.fields.map((child) => child.key))
    byKey.set(field.key, {
      key: field.key,
      fields: [...before.fields, ...field.fields.filter((child) => !children.has(child.key))],
    })
  }
  for (const stage of [FormStage.edit, FormStage.create])
    for (const field of inMinorUnits(resource.formFields(stage))) add(field)
  for (const name of Object.keys(resource.relations))
    for (const field of inMinorUnits([{ key: name, fields: resource.embeddedColumns(name) }])) add(field)
  for (const column of inMinorUnits([...resource.columns(), ...resource.recordColumns()])) {
    const [head = "", ...rest] = column.key.split(".")
    const isChild = byKey.get(head)?.fields?.some((child) => child.key === rest.join(".")) === true
    if (!isChild) add(column)
  }
  const fields = [...byKey.values()]
  known.set(resource, fields)
  return fields
}

/** A record's amounts as people see them: `shownValues` over everything its resource declares. */
export function shownRecord(resource: AmountSource, row: Values, record?: unknown): Values {
  return shownValues(amountFieldsOf(resource), row, record)
}

/** An input's amounts as the resource stores them: 12.34 as 1234. `record` is the one it changes. */
export function storedRecord(resource: AmountSource, input: Values, record?: unknown): Values {
  return storedValues(amountFieldsOf(resource), input, record)
}

type ShownLimits = Amount & {
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly multipleOf?: number | undefined
}

/**
 * A field as its control shows it: its currency for these values, and for an amount in minor units its limits in the
 * unit people type (`min: 100` cents is 1). The field itself when nothing about it depends on the record.
 */
export function shownField<Field extends ShownLimits>(
  field: Field,
  row?: unknown,
  record?: unknown,
): Field & { readonly currency?: string | undefined } {
  const currency = currencyOf(field, row, record)
  if (field.minorUnits !== true) return { ...field, currency }
  const { min, max, multipleOf } = field
  const shown = (value: number) => fromMinorUnits(value, currency)
  return {
    ...field,
    currency,
    ...(min === undefined ? {} : { min: shown(min) }),
    ...(max === undefined ? {} : { max: shown(max) }),
    ...(multipleOf === undefined ? {} : { multipleOf: shown(multipleOf) }),
  }
}

type AmountIssue = StandardIssue & { readonly code?: unknown; readonly maximum?: number; readonly field?: string }

const limits = [
  ["minimum", "issues.min", "min"],
  ["maximum", "issues.max", "max"],
  ["divisor", "issues.multipleOf", "multipleOf"],
  ["requirement", undefined, undefined],
] as const

type Found = { amount: Amount; row: unknown; record: unknown }

function amountAt(
  fields: readonly AmountField[],
  path: string,
  values: unknown,
  row: unknown,
  record: unknown,
): Found | undefined {
  for (const field of fields) {
    if (field.minorUnits === true && field.key === path) return { amount: field, row, record }
    if (!field.fields || !path.startsWith(`${field.key}.`)) continue
    const rest = path.slice(field.key.length + 1)
    const value = valueAt(values, field.key)
    if (!Array.isArray(value)) return amountAt(field.fields, rest, value, value, row)
    const [index = "", ...inner] = rest.split(".")
    const line: unknown = value[Number(index)]
    return amountAt(field.fields, inner.join("."), line, line, row)
  }
  return undefined
}

function shownIssue(issue: StandardIssue, { amount, row, record }: Found, locale: Locale | undefined): StandardIssue {
  const currency = currencyOf(amount, row, record)
  const given: Record<string, unknown> = { ...issue, message: issue.message, path: issue.path }
  let { message } = issue
  for (const [key, text, param] of limits) {
    const stored = given[key]
    const limit = typeof stored === ValueType.bigint ? Number(stored) : stored
    if (!isNumber(limit)) continue
    const shown = fromMinorUnits(limit, currency)
    given[key] = shown
    const kind = limitKind(given, text, param)
    if (kind === undefined || shown === limit) continue
    // Spec: a library writes the limit in plain digits; App SDK's own sentence groups them, "1,000,000".
    const own = ownText(english, kind.text, { [kind.param]: limit })
    if (message.includes(String(limit)) || message === own)
      message = ownText(english, kind.text, { [kind.param]: shown }, locale)
  }
  return { ...given, message, ...(issue.path === undefined ? {} : { path: issue.path }) }
}

// Spec: Valibot names a limit `requirement` and says which one it is in `type`.
function limitKind(issue: Values, text: string | undefined, param: string | undefined) {
  if (text !== undefined && param !== undefined) return { text, param }
  const named = new Map([
    ["min_value", { text: "issues.min", param: "min" }],
    ["max_value", { text: "issues.max", param: "max" }],
    ["multiple_of", { text: "issues.multipleOf", param: "multipleOf" }],
  ])
  return named.get(String(issue.type))
}

/** An amount in minor units found in a record: where it is, the stored value and the currency it's in. */
export type FoundAmount = {
  readonly path: readonly PropertyKey[]
  readonly value: unknown
  readonly currency: string | undefined
  /** Where its currency should be, for one nothing says it of. */
  readonly missing?: string
}

const missingOf = (field: AmountField, row: unknown, record: unknown) =>
  isCurrencyUnknown(field, row, record) ? { missing: field.currencyField ?? "currency" } : {}

type Money = FoundAmount & { readonly isMinor: boolean }

function amountsUnder(
  fields: readonly AmountField[],
  values: unknown,
  row: unknown,
  record: unknown,
  at: readonly PropertyKey[] = [],
): Money[] {
  return fields.flatMap((field): Money[] => {
    const value = valueAt(values, field.key)
    const path = [...at, ...field.key.split(".")]
    const children = field.fields
    if (!children)
      return [
        {
          path,
          value,
          currency: currencyOf(field, row, record),
          isMinor: field.minorUnits === true,
          ...missingOf(field, row, record),
        },
      ]
    if (!Array.isArray(value)) return isRecord(value) ? amountsUnder(children, value, value, row, path) : []
    return value.flatMap((line: unknown, index) => amountsUnder(children, line, line, row, [...path, index]))
  })
}

/** Every amount in minor units of `values`, its lines' too. `record` is the saved record under the values. */
export function amountsIn(fields: readonly AmountField[], values: unknown, record?: unknown): FoundAmount[] {
  const base = valuesOver(values, record)
  return amountsUnder(inMinorUnits(fields), values, base, base)
}

function savedAt(values: unknown, saved: unknown, [head, ...rest]: readonly PropertyKey[]): unknown {
  if (head === undefined) return saved
  if (Array.isArray(values)) {
    const line: unknown = values[Number(head)]
    const own: unknown = Array.isArray(saved)
      ? saved.find((entry: unknown) => namesRecord(valueAt(line, "id"), entry))
      : undefined
    return savedAt(line, own, rest)
  }
  return savedAt(valueAt(values, String(head)), valueAt(saved, String(head)), rest)
}

type Wording = { locale: Locale | undefined; labelOf: ((path: string) => string | undefined) | undefined }

function amountIssue({ path, value, currency, missing, isMinor }: Money, { locale, labelOf }: Wording): AmountIssue[] {
  // Spec: zero is zero in any currency.
  if (missing !== undefined && isNumber(value) && value !== 0) {
    const field = labelOf?.(missing) ?? missing
    return [{ code: "currency", field, path, message: ownText(english, "issues.currency", { field }, locale) }]
  }
  if (!isNumber(value)) return []
  const isWhole = Number.isInteger(isMinor ? value : toMinorUnits(value, currency))
  if (isWhole && (!isMinor || Math.abs(value) <= maxMinorUnits)) return []
  if (isWhole) {
    const maximum = fromMinorUnits(maxMinorUnits, currency)
    return [{ code: "too_big", maximum, path, message: ownText(english, "issues.max", { max: maximum }, locale) }]
  }
  const maximum = currencyDigits(currency)
  return [{ code: "decimals", maximum, path, message: ownText(english, "issues.decimals", { max: maximum }, locale) }]
}

export type AmountsSchemaOptions = {
  /** The saved record under the values, for a currency they leave out. */
  record?: unknown
  /** For lines checked apart from it: the record they're in. */
  parent?: unknown
  /** What an edit leaves as it was: an amount equal to its saved one passes in an unknown currency too. */
  saved?: unknown
  /** The label of the field that should say a currency, by its path. */
  labelOf?: ((path: string) => string | undefined) | undefined
  locale?: Locale | undefined
}

const anyValue: StandardSchema = {
  "~standard": { version: 1, vendor: "app-sdk", validate: (value) => ({ value }) },
}

/**
 * `schema` for values with money: it still checks what's sent, the limits of an amount in minor units are worded in
 * the unit people type, and one with more decimals than its currency has is an issue of its own rather than a rounding.
 * So is an amount whose currency isn't known, in either unit: nobody can say how many decimals it takes.
 * Without money it's `schema` itself; without a schema, only the amounts are checked.
 */
export function amountsSchema<Input, Output>(
  schema: StandardSchema<Input, Output>,
  fields: readonly AmountField[],
  options?: AmountsSchemaOptions,
): StandardSchema<Input, Output>
export function amountsSchema(
  schema: undefined,
  fields: readonly AmountField[],
  options?: AmountsSchemaOptions,
): StandardSchema
export function amountsSchema(
  schema: StandardSchema = anyValue,
  fields: readonly AmountField[] = [],
  { record, parent, saved, labelOf, locale }: AmountsSchemaOptions = {},
): StandardSchema {
  const amounts = moneyIn(fields)
  if (amounts.length === 0) return schema
  const settle = (result: StandardResult<unknown>, values: unknown): StandardResult<unknown> => {
    const base = valuesOver(values, record)
    const own = amountsUnder(amounts, values, base, parent ?? base).flatMap((amount) =>
      amount.missing !== undefined && savedAt(values, saved, amount.path) === amount.value
        ? []
        : amountIssue(amount, { locale, labelOf }),
    )
    if (result.issues === undefined) return own.length === 0 ? result : { issues: own }
    const refused = new Set(own.map(issuePath))
    const others = result.issues.flatMap((issue) => {
      const path = issuePath(issue)
      if (refused.has(path)) return []
      const found = amountAt(amounts, path, values, base, parent ?? base)
      return [found ? shownIssue(issue, found, locale) : issue]
    })
    return { issues: [...own, ...others] }
  }
  return {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate(values) {
        const result = schema["~standard"].validate(values)
        return result instanceof Promise ? result.then((settled) => settle(settled, values)) : settle(result, values)
      },
    },
  }
}

// Spec: one number is compared with rows in any currency, so a filter counts in its own or, for its decimals, the app's.
const filterScale = (filter: Amount): string | undefined => currencyOf(filter, {}) ?? appMoney()?.currency

/** How a filter's amount in minor units is typed and read, in its own currency or, over rows in several, the app's decimals. */
export function filterAmount(fmt: Formatter, filter: ResolvedFilter) {
  const currency = filterScale(filter)
  return {
    decimals: currencyDigits(currency),
    shown: (stored: number) => fromMinorUnits(stored, currency),
    stored: (typed: number) => toMinorUnits(typed, currency),
    /** The stored amount in words: money in the filter's own currency, a number without one. */
    text: (stored: number) => filterAmountText(fmt, filter, stored),
  }
}

function filterAmountText(fmt: Formatter, filter: Amount & { readonly kind?: string }, value: number): string {
  if (!isCurrencyUnknown(filter, {})) return amountText(fmt, filter, value)
  return amountText(
    fmt,
    { minorUnits: filter.minorUnits, currency: filterScale(filter), kind: ColumnKind.number },
    value,
  )
}

const changeNumbers = (value: unknown, change: (value: number) => number): unknown => {
  if (isNumber(value)) return change(value)
  if (Array.isArray(value)) return value.map((entry: unknown) => changeNumbers(entry, change))
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, changeNumbers(entry, change)]))
}

function changedFilter(
  resource: AnyResource,
  filter: Values,
  change: (filter: ResolvedFilter, value: number, currency: string | undefined) => number,
): Values {
  const amounts = new Map(
    resource.filters().flatMap((entry) => (entry.minorUnits === true ? [[entry.key, entry] as const] : [])),
  )
  if (amounts.size === 0) return filter
  return Object.fromEntries(
    Object.entries(filter).map(([key, value]) => {
      const amount = amounts.get(key)
      if (!amount) return [key, value]
      const currency = filterScale(amount)
      return [key, changeNumbers(value, (number) => change(amount, number, currency))]
    }),
  )
}

/**
 * A list's filter with its amounts in minor units as people see them. A filter over rows in several currencies reads
 * in its own `currency`, or with the decimals of the app's.
 */
export function shownFilter(resource: AnyResource, filter: Values): Values {
  return changedFilter(resource, filter, (_entry, value, currency) => fromMinorUnits(value, currency))
}

/**
 * `shownFilter` the other way round: `{ total: { op: "gte", value: 12.34 } }` as the service reads it. Throws a `RangeError` that
 * says so for an amount with more decimals than its currency has.
 */
export function storedFilter(resource: AnyResource, filter: Values): Values {
  return changedFilter(resource, filter, (entry, value, currency) => {
    const stored = toMinorUnits(value, currency)
    if (Number.isInteger(stored)) return stored
    const problem = ownText(english, "issues.decimals", { max: currencyDigits(currency) }, resource.locale)
    throw new RangeError(`${entry.label}: ${problem}`)
  })
}
