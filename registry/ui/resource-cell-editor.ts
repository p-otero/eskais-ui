"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import {
  currencyDigits,
  failedError,
  fieldValueOf,
  formSchemaOf,
  RefusalSubject,
  refuseUnknown,
  isCurrencyUnknown,
  shownAmount,
  shownField,
  storedAmount,
  toMinorUnits,
  trimmedText,
  validate,
  valueAt,
} from "@eskais/app-sdk/blocks"
import { JsonType } from "@eskais/app-sdk"
import {
  DecisionKind,
  FieldKind,
  FormStage,
  conflictText,
  isEditConflict,
  RefusalKind,
  ResourceAction,
  type AppError,
  type DataLabels,
  type Decision,
  type Locale,
  type ResolvedColumn,
  type ResolvedField,
  type Resource,
  type Session,
} from "@eskais/app-sdk"
import type { useResourceLayer, useResourceMutations } from "@eskais/app-sdk/react"

import { cellFields, isChosen } from "@/components/ui/resource-cell-fields"
import type { ResourceViewCells } from "@/components/ui/resource-view-agent"
import { permitted } from "@/components/ui/resource-kit"
import { issueFromSchema, resolveFormMessage, type FormIssue } from "@/components/ui/form-messages"
import { isOneOf, isRecord, stringOf } from "@/lib/narrow"
import { NumberTextStatus, readNumberText } from "@/lib/number-text"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const numericKinds = [FieldKind.number, FieldKind.currency] as const

/** Why an edit of a cell didn't save: not allowed, a value the checks refuse, a newer version saved, the service. */
const CellFailure = {
  unavailable: "unavailable",
  invalid: "invalid",
  conflict: "conflict",
  failed: "failed",
} as const
type CellFailure = (typeof CellFailure)[keyof typeof CellFailure]

class CellEditError extends Error {
  readonly kind: CellFailure

  constructor(kind: CellFailure, message: string, cause?: unknown) {
    super(message, { cause })
    this.kind = kind
    this.name = "CellEditError"
  }
}

type CellRefusal = {
  field?: undefined
  reason: string
  /** A reason a person reads on the cell (the session can't update the record), not a column that never edits. */
  shown: boolean
}

type CellCheck<T> = { field: ResolvedField<T>; reason?: undefined; shown?: undefined } | CellRefusal

// Spec: an agent writes numbers plainly, `1.234` being 1.234; a person as their language does, where it can be 1234.
const NumberWriting = { local: "local", plain: "plain" } as const
type NumberWriting = (typeof NumberWriting)[keyof typeof NumberWriting]

type CellEditor<T> = {
  /** The columns that edit in place. */
  keys: ReadonlySet<string>
  /** The field that edits the column, whatever the session may do. */
  fieldOf: (key: string) => ResolvedField<T> | undefined
  /** The row holds the chosen id, and its related record isn't read yet. */
  awaitsRecord: (row: T, key: string, id: unknown) => boolean
  /** Whether the field's value is chosen (a list, a calendar, a search) rather than typed. */
  chooses: (field: ResolvedField<T>) => boolean
  /** The field that edits the cell, or why the session (the person's, or the agent's given here) can't edit it. */
  check: (row: T, key: string, as?: Session) => CellCheck<T>
  /** The value the column's field edits: a relation's id for the column of its record. */
  value: (row: T, key: string) => unknown
  /** The text the editor starts from, as `parse` reads it: a number in the locale, an amount in the unit people type. */
  text: (row: T, key: string) => string
  /** Why `text` can't be saved in the field, checked as it's typed: empty when required, not a number, out of range. */
  issue: (field: ResolvedField<T>, row: T, text: string, writing?: NumberWriting) => string | undefined
  /**
   * Checks the value with the resource's schema, then saves it through the update op: every cached copy shows it at
   * once and goes back if the save fails. Fails with a `CellEditError` that says why.
   */
  save: (row: T, key: string, value: unknown, as?: Session) => Promise<T>
  /**
   * Turns typed text, or a choice, into the field's value: a number for a number or currency, read as `writing` says
   * (text that isn't one stays, for `issue` to refuse), an option's value for its label, a related record's id, `null`
   * for empty. An amount in minor units is stored in them, in the currency of `row`.
   */
  parse: (field: ResolvedField<T>, row: T, text: string, writing?: NumberWriting) => unknown
}

function textOf(value: unknown) {
  if (value === undefined || value === null) return ""
  return stringOf(value)
}

const numericTypes = [JsonType.number, JsonType.integer] as const

function typedNumber(text: string, locale: string, writing: NumberWriting) {
  if (text === "") return null
  const plain = writing === NumberWriting.plain ? Number(text) : Number.NaN
  if (Number.isFinite(plain)) return plain
  const reading = readNumberText(text, locale)
  return reading.status === NumberTextStatus.number ? reading.value : text
}

// Spec: the most fraction digits every `Intl.NumberFormat` takes, so the text is the whole number and never rounded.
const everyDigit = { useGrouping: false, maximumFractionDigits: 20 } as const

type Typing = { locale: string; writing: NumberWriting }

function typedValue<T>(field: ResolvedField<T>, row: T, text: string, { locale, writing }: Typing): unknown {
  const trimmed = text.trim()
  if (isOneOf(numericKinds, field.kind)) return typedNumber(trimmed, locale, writing)
  if (!isChosen(field)) return field.trim === true ? trimmedText(text, fieldValueOf(field, row)) : text
  if (trimmed === "") return null
  if (field.kind === FieldKind.resource) return field.resource?.().parseId(trimmed) ?? trimmed
  const options = typeof field.options === "function" ? [] : (field.options ?? [])
  const chosen =
    options.find((option) => option.value === trimmed) ??
    options.find((option) => option.label.toLocaleLowerCase() === trimmed.toLocaleLowerCase())
  const value = chosen?.value ?? trimmed
  return isOneOf(numericTypes, field.valueType) && Number.isFinite(Number(value)) ? Number(value) : value
}

// Spec: a choice among amounts holds the values stored; only a typed one is in the unit people type.
const typedAmount = <T>(field: ResolvedField<T>) => (isOneOf(numericKinds, field.kind) ? field : {})

const storedValue = <T>(field: ResolvedField<T>, row: T, value: unknown) =>
  storedAmount(typedAmount(field), value, row, row)

type CellEditorContext<T, Id, F> = Pick<
  ReturnType<typeof useResourceLayer<Resource<T, Id, F>>>,
  "session" | "labels" | "errors" | "locale" | "localeCode"
> & {
  resource: Resource<T, Id, F>
  mutations: ReturnType<typeof useResourceMutations<T, Id, F>>
}

/** The editor of a table's `editable` columns, for `useResourceCellEdit`. */
function createCellEditor<T, Id, F>(
  columns: readonly ResolvedColumn<T>[],
  { session, labels, errors, locale, localeCode, resource, mutations }: CellEditorContext<T, Id, F>,
): CellEditor<T> {
  const all = resource.formFields(FormStage.edit)
  const fields = cellFields(resource, columns)
  const message = (field: ResolvedField<T>, issue: Omit<FormIssue, "field" | "label">) =>
    resolveFormMessage({ ...issue, field: field.key, label: field.label }, labels.issues)
  const noCurrency = (field: ResolvedField<T>) => {
    const path = field.currencyField ?? "currency"
    return message(field, { code: "currency", params: { field: resource.fieldLabel(path) ?? path } })
  }
  const issue = (field: ResolvedField<T>, row: T, text: string, writing: NumberWriting = NumberWriting.local) => {
    const value = typedValue(field, row, text, { locale: localeCode, writing })
    const { min, max, currency } = shownField(field, row, row)
    if (value === null || value === "")
      return field.required ? message(field, { code: "required", params: {} }) : undefined
    if (typeof value !== "number")
      return isOneOf(numericKinds, field.kind) ? message(field, { code: "invalid", params: {} }) : undefined
    if (min !== undefined && value < min) return message(field, { code: "min", params: { min } })
    if (max !== undefined && value > max) return message(field, { code: "max", params: { max } })
    if ((field.minorUnits === true || currency !== undefined) && !Number.isInteger(toMinorUnits(value, currency)))
      return message(field, { code: "decimals", params: { max: currencyDigits(currency) } })
    return undefined
  }
  const valueOf = (row: T, key: string) => {
    const field = fields.get(key)
    return field === undefined ? valueAt(row, key) : fieldValueOf(field, row)
  }
  const check = (row: T, key: string, as = session): CellCheck<T> => {
    const field = fields.get(key)
    if (!field || permitted([field], as).length === 0)
      return { reason: refuseUnknown(RefusalSubject.editableColumn, key, locale).reason, shown: false }
    const refused = decisionReason(
      resource.check(ResourceAction.update, row, { session: as, notAllowed: labels.notAllowed }),
    )
    if (refused !== undefined) return { reason: refused, shown: true }
    if (field.readOnly(row, { row, values: row, session: as }))
      return { reason: labels.refusals.fieldReadOnly, shown: false }
    if (field.ruled === true && field.hidden(row, { row, values: row, session: as }))
      return { reason: labels.refusals.fieldHidden, shown: false }
    if (field.minorUnits === true && isCurrencyUnknown(field, row, row))
      return { reason: noCurrency(field), shown: true }
    return { field }
  }
  const refusalText = (field: ResolvedField<T>, failure: AppError) => {
    const labelOf = (path: string) => (path === field.key ? field.label : all.find(({ key }) => key === path)?.label)
    const said = errors.fieldTexts(failure, locale, labelOf, { resource: resource.key })
    return said[field.key] ?? Object.values(said)[0] ?? errors.text(failure, locale, labels.errors)
  }
  const save = async (row: T, key: string, value: unknown, as = session) => {
    const checked = check(row, key, as)
    if (!checked.field) throw new CellEditError(CellFailure.unavailable, checked.reason)
    const own = checked.field.key
    const values = { ...(isRecord(row) ? row : {}), [own]: value }
    const schema = formSchemaOf(resource, FormStage.edit, [own], { record: row, session: as })
    const result = schema ? await validate(schema, values) : { value: values }
    if (result.issues !== undefined) {
      const [first] = result.issues
      const text = first ? resolveFormMessage(issueFromSchema(first, values), labels.issues) : ""
      throw new CellEditError(CellFailure.invalid, text)
    }
    const output = isRecord(result.value) ? result.value : values
    // Spec: spaces added at the ends of a text are no change, so there's nothing to save.
    if (checked.field.trim === true && output[own] === valueOf(row, key)) return row
    try {
      return await mutations.update(resource.idOf(row), resource.inputOf({ [own]: output[own] }), {
        optimistic: true,
        version: resource.versionOf(row),
        base: row,
        session: as,
      })
    } catch (error) {
      if (isEditConflict<T>(error))
        throw new CellEditError(CellFailure.conflict, conflictText(resource, error, { errors, locale, labels }), error)
      throw new CellEditError(CellFailure.failed, refusalText(checked.field, errors.classify(error)), error)
    }
  }
  return {
    keys: new Set(fields.keys()),
    fieldOf: (key) => fields.get(key),
    awaitsRecord(row, key, id) {
      const relation = fields.get(key)?.relation
      return relation !== undefined && valueOf(row, key) === id && valueAt(row, relation.name) === undefined
    },
    chooses: isChosen,
    check,
    value: valueOf,
    text(row, key) {
      const value = valueOf(row, key)
      const field = fields.get(key)
      if (!field || !isOneOf(numericKinds, field.kind)) return textOf(value)
      const shown = shownAmount(field, value, row, row)
      return typeof shown === "number" ? new Intl.NumberFormat(localeCode, everyDigit).format(shown) : textOf(shown)
    },
    issue,
    save,
    parse: (field, row, text, writing = NumberWriting.local) =>
      storedValue(field, row, typedValue(field, row, text, { locale: localeCode, writing })),
  }
}

type CellAgent = {
  labels: Pick<DataLabels, "refusal" | "refusals">
  locale: Locale
  /** The agent's, from `useAgentSession`. */
  session: Session | undefined
  /** The saved record as agents read it. */
  shown: (row: unknown) => unknown
}

function agentError(error: unknown, { refusal }: CellAgent["labels"]) {
  if (!(error instanceof CellEditError)) return error
  switch (error.kind) {
    case CellFailure.unavailable:
      return new ActionRefusedError(
        "editCell",
        { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: error.message },
        refusal,
      )
    case CellFailure.invalid:
      return new Error(`editCell isn't valid: ${error.message}`)
    case CellFailure.conflict:
      return new ActionRefusedError(
        "editCell",
        { kind: DecisionKind.denied, code: RefusalKind.refused, reason: error.message },
        refusal,
      )
    case CellFailure.failed:
      return failedError("editCell", error.message, error.cause)
  }
}

/** `editCell` for agents over the rows on the page: the same checks and save as a person's edit, failing with why. */
function cellsForAgents<T>(
  editor: CellEditor<T>,
  rows: readonly T[],
  idOf: (row: T) => string,
  { labels, locale, session, shown }: CellAgent,
): ResourceViewCells {
  const rowOf = (id: string) => rows.find((row) => idOf(row) === id)
  const noRow = (id: string) => refuseUnknown(RefusalSubject.record, id, locale).reason
  return {
    check(id, key) {
      const row = rowOf(id)
      return row === undefined ? noRow(id) : editor.check(row, key, session).reason
    },
    async edit(id, key, given) {
      const row = rowOf(id)
      const field = row === undefined ? undefined : editor.check(row, key, session).field
      if (row === undefined || !field)
        throw new ActionRefusedError(
          "editCell",
          { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: noRow(id) },
          labels.refusal,
        )
      const issue = editor.issue(field, row, textOf(given), NumberWriting.plain)
      if (issue !== undefined) throw new Error(`editCell isn't valid: ${issue}`)
      try {
        const value =
          typeof given === "string"
            ? editor.parse(field, row, given, NumberWriting.plain)
            : storedValue(field, row, given)
        return shown(await editor.save(row, key, value, session))
      } catch (error) {
        throw agentError(error, labels)
      }
    },
  }
}

export { CellEditError, CellFailure, cellsForAgents, createCellEditor }
export type { CellCheck, CellEditor }
