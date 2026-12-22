import { actionsOf } from "../action/is-action.ts"
import { ColumnKind, FieldKind, FormStage, RelationKind } from "../core/constants.ts"
import type { HistoryLabels } from "../core/history-labels.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import { readable } from "../core/readable.ts"
import { shortId } from "../core/short-id.ts"
import { format, ListJoin, type Formatter } from "../i18n/fmt.ts"
import { packageEnglish } from "../i18n/current-locale.ts"
import { historyLabelsOf } from "../i18n/history-messages.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { lookup } from "../i18n/locale.ts"
import type { AnyResource, Option, ResolvedColumn, ResolvedField } from "../resource/resource-types.ts"
import { amountText } from "../money/amount-text.ts"
import { isCurrencyUnknown, shownAmount, type Amount } from "../money/amount.ts"
import { shownValues } from "../resource/amounts.ts"
import { isNameHidden, type RelatedReader } from "../resource/name-hidden.ts"
import { valueAt } from "../services/memory-query.ts"
import {
  isActionEntry,
  isWholeRow,
  RevisionKind,
  type HistoryChange,
  type HistoryEntry,
  type RevisionChange,
} from "./history.ts"

/** Which value of a change: the one before the revision or the one after. */
export const ChangeSide = { before: "before", after: "after" } as const
export type ChangeSide = (typeof ChangeSide)[keyof typeof ChangeSide]

export type HistoryWordsOptions = {
  /** Default the resource's locale's, in its gender. */
  labels?: HistoryLabels
  /** Default `format` in the resource's locale. */
  format?: Formatter
  /**
   * Who reads it: a related record is hidden from whoever may not see the field that names it, so without a session it
   * is too.
   */
  session?: RelatedReader["session"]
  /** A related record's title when it's at hand (a block reads the query cache); the id otherwise. */
  relationTitle?: (resource: AnyResource, id: unknown) => string | undefined
}

/**
 * What a sentence says of an entry. An entry of your own needs only who and what: a review the record carries is
 * `{ action: review.verdict, actor: review.by, reason: review.reason }`.
 */
export type HistorySentence = Partial<Omit<HistoryEntry, "id" | "revision" | "at" | "snapshot">>

/** A record on each side of a change. */
export type ChangeRecords = { readonly before?: unknown; readonly after?: unknown }

/**
 * A record before and after a revision's `changes`, from the one after it: its own fields put back, not its lines'.
 * Over a history, newest first, each entry's `before` is the next one's `after`.
 */
export function changeRecords(changes: readonly (RevisionChange | HistoryChange)[], after: unknown): ChangeRecords {
  const own = changes.filter((change) => !("rows" in change && change.rows !== undefined) && !change.path.includes("."))
  const sideOf = (side: ChangeSide) =>
    Object.fromEntries(own.flatMap((change) => (change[side] === undefined ? [] : [[change.path, change[side]]])))
  const record = isRecord(after) ? after : {}
  return { before: { ...record, ...sideOf(ChangeSide.before) }, after: { ...record, ...sideOf(ChangeSide.after) } }
}

/** A history entry in words, with the resource's field labels and value formatting. */
export type HistoryWords = {
  /** The field's label; inside a row, with the row: "Quantity (Lines #7)". */
  field(change: HistoryChange): string
  /** `records` is the record before and after the change (`changeRecords`), for an amount whose currency is in it. */
  value(change: HistoryChange, side: ChangeSide, records?: ChangeRecords): string
  /**
   * The value itself as agents read it: 12.34 for 1234 in minor units, any other as it's stored. An amount whose
   * currency nothing says is in words that say so.
   */
  shown(change: HistoryChange, side: ChangeSide, records?: ChangeRecords): unknown
  /** "Status: Draft → Paid", "Added Lines #7", "Password: changed (hidden)". */
  change(change: HistoryChange, records?: ChangeRecords): string
  kind(kind: RevisionKind): string
  /** The actor's name, else its id, else "Someone". */
  actor(entry: Pick<HistoryEntry, "actor">): string
  /** An action's name: the label of the resource's action, else the backend's name as words ("Approved"). */
  action(action: string): string
  /** `resources.<resource>.steps.<step>` in the locale, else the backend's name as words ("Finance"). */
  step(step: string): string
  /**
   * Who did what: "Ana Ruiz changed Status and Total", "Leo Gil created the record". An action reads with the
   * catalog's `resources.<resource>.did.<action>` after the name, "Ana Ruiz approved it"; without one, with the
   * backend's `message`, and with neither as "Approve · Ana Ruiz".
   */
  entry(entry: HistorySentence): string
  /** `entry` with its step and what the person wrote, on one line: "Leo Gil rejected it (Finance): no receipt". */
  summary(entry: HistorySentence): string
}

type FieldNode = Amount & {
  readonly key: string
  readonly kind: FieldKind
  readonly label: string
  readonly options?: ResolvedField<never>["options"]
  readonly fields?: readonly FieldNode[] | undefined
}

function collectFields(fields: readonly FieldNode[], prefix: string, found: Map<string, FieldNode>) {
  for (const field of fields) {
    const path = prefix === "" ? field.key : `${prefix}.${field.key}`
    if (!found.has(path)) found.set(path, field)
    if (field.fields) collectFields(field.fields, path, found)
  }
}

const lastDot = (path: string) => path.lastIndexOf(".")

const rowIdOf = (value: unknown) =>
  isRecord(value) && (isString(value.id) || isNumber(value.id)) ? value.id : undefined

const placeOf = (change: HistoryChange, side: ChangeSide, records: ChangeRecords = {}) => {
  const record = records[side]
  const id = change.rows?.at(-1)
  if (id === undefined) return { row: record, record }
  const lines = valueAt(record, change.path.slice(0, lastDot(change.path)))
  const row: unknown = Array.isArray(lines) ? lines.find((entry: unknown) => String(rowIdOf(entry)) === id) : undefined
  return { row, record }
}

/**
 * Words a resource's history in its locale: `historyWords(resource.in(locale))`. Field labels are the resource's,
 * enum values read through their `defineValues` or options, dates and numbers through `format`, and a related id
 * through `relationTitle`.
 */
export function historyWords(resource: AnyResource, options: HistoryWordsOptions = {}): HistoryWords {
  const locale = resource.locale ?? packageEnglish
  const labels = dataLabelsOf(locale, resource.gender, resource.key)
  const text = options.labels ?? historyLabelsOf(locale, resource.gender, resource.key)
  const fmt = options.format ?? format(resource.locale ?? "en")
  const fields = new Map<string, FieldNode>()
  collectFields(resource.formFields(FormStage.edit), "", fields)
  collectFields(resource.formFields(FormStage.create), "", fields)
  const columns = new Map<string, ResolvedColumn<unknown>>(
    resource.recordColumns().map((column) => [column.key, column]),
  )
  const relations = Object.values(resource.relations).flatMap((relation) =>
    relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany ? [relation] : [],
  )

  const labelOf = (path: string): string => {
    const known = fields.get(path)?.label ?? columns.get(path)?.label ?? resource.fieldLabel(path)
    if (known !== undefined) return known
    const at = lastDot(path)
    return at === -1 ? path : (resource.fieldLabel(path.slice(at + 1)) ?? path.slice(at + 1))
  }

  const optionsOf = (path: string): readonly Option[] | undefined => {
    const own = fields.get(path)?.options
    return columns.get(path)?.options ?? (Array.isArray(own) ? own : undefined)
  }

  const kindOf = (path: string): string | undefined => columns.get(path)?.kind ?? fields.get(path)?.kind

  const amountOf = (path: string) =>
    [columns.get(path), fields.get(path)].find(
      (entry) => entry?.kind === ColumnKind.currency || entry?.minorUnits === true,
    )

  const show = (path: string, value: unknown, row?: unknown, record: unknown = row): string => {
    if (value === undefined || value === null || value === "") return labels.notSet
    if (Array.isArray(value))
      return value.length === 0
        ? labels.notSet
        : fmt.list(
            value.map((entry: unknown) => show(path, entry, row, record)),
            ListJoin.unit,
          )
    const relation = relations.find((entry) => entry.key === path)
    if (relation && (isString(value) || isNumber(value))) {
      if (isNameHidden(relation, options.session)) return text.hiddenValue
      const target = relation.target().in(resource.locale)
      return options.relationTitle?.(target, value) ?? String(value)
    }
    const option = optionsOf(path)?.find((entry) => entry.value === String(value))
    if (option) return option.label
    if (isBoolean(value)) return value ? labels.yes : labels.no
    const kind = kindOf(path)
    if ((isString(value) || isNumber(value) || value instanceof Date) && !Number.isNaN(new Date(value).getTime())) {
      if (kind === ColumnKind.date || kind === FieldKind.date) return fmt.date(value)
      if (kind === ColumnKind.datetime || kind === ColumnKind.relativeTime || kind === FieldKind.datetime)
        return fmt.dateTime(value)
    }
    if (value instanceof Date) return fmt.dateTime(value)
    const amount = isNumber(value) ? amountOf(path) : undefined
    if (isNumber(value)) return amount ? amountText(fmt, amount, value, row, record) : fmt.number(value)
    if (isString(value)) return value
    const id = rowIdOf(value)
    if (id !== undefined) return text.row(labelOf(path), String(id))
    return JSON.stringify(value)
  }

  const rowOf = (change: HistoryChange) => {
    const id = change.rows?.at(-1)
    if (id === undefined) return undefined
    const whole = isWholeRow(change)
    const container = whole ? change.path : change.path.slice(0, Math.max(0, lastDot(change.path)))
    return { whole, label: text.row(labelOf(container), id) }
  }

  const showSide = (change: HistoryChange, side: ChangeSide, records?: ChangeRecords) => {
    const { row, record } = placeOf(change, side, records)
    return show(change.path, change[side], row, record)
  }

  const shown = (change: HistoryChange, side: ChangeSide, records?: ChangeRecords): unknown => {
    const value = change[side]
    const amount = amountOf(change.path)
    const { row, record } = placeOf(change, side, records)
    if (amount && isNumber(value) && isCurrencyUnknown(amount, row, record))
      return amountText(fmt, amount, value, row, record)
    if (amount) return shownAmount(amount, value, row, record)
    const children = fields.get(change.path)?.fields
    const shownRow = (entry: unknown) => (isRecord(entry) && children ? shownValues(children, entry, record) : entry)
    return Array.isArray(value) ? value.map(shownRow) : shownRow(value)
  }

  const field = (change: HistoryChange) => {
    const row = rowOf(change)
    if (row === undefined) return labelOf(change.path)
    return row.whole ? row.label : text.inRow(labelOf(change.path), row.label)
  }

  const kindText = (kind: RevisionKind) =>
    kind === RevisionKind.created ? text.created : kind === RevisionKind.removed ? text.removed : text.updated
  const actor = (entry: Pick<HistoryEntry, "actor">) => entry.actor?.name ?? entry.actor?.id ?? text.someone
  const catalogWord = (group: string, name: string) =>
    lookup(resource.locale, `resources.${resource.key}.${group}.${name}`)
  const step = (name: string) => catalogWord("steps", name) ?? readable(name)
  const action = (name: string) => {
    const short = shortId(name, resource.key)
    const own = actionsOf(resource).find((candidate) => shortId(candidate.id, resource.key) === short)
    return own?.label ?? readable(short)
  }
  const actionSentence = (entry: HistorySentence) => {
    const said =
      (entry.action === undefined ? undefined : catalogWord("did", shortId(entry.action, resource.key))) ??
      entry.message
    return said === undefined ? `${action(entry.action ?? "")} · ${actor(entry)}` : text.did(actor(entry), said)
  }
  const sentence = (entry: HistorySentence) => {
    if (isActionEntry(entry)) return actionSentence(entry)
    const { kind = RevisionKind.updated, changes = [] } = entry
    if (kind === RevisionKind.updated && changes.length === 0) return `${kindText(kind)} · ${actor(entry)}`
    return text.entry(kind, actor(entry), fmt.list([...new Set(changes.map(field))]))
  }

  return {
    field,
    value: (change, side, records) => (change.hidden ? "" : showSide(change, side, records)),
    shown: (change, side, records) => (change.hidden ? undefined : shown(change, side, records)),
    change(change, records) {
      if (change.hidden) return text.hidden(field(change))
      const row = rowOf(change)
      if (row?.whole === true) return change.after === undefined ? text.rowRemoved(row.label) : text.rowAdded(row.label)
      return text.change(
        field(change),
        showSide(change, ChangeSide.before, records),
        showSide(change, ChangeSide.after, records),
      )
    },
    kind: kindText,
    actor,
    action,
    step,
    entry: sentence,
    summary(entry) {
      const said = entry.step === undefined ? sentence(entry) : text.atStep(sentence(entry), step(entry.step))
      return entry.reason === undefined ? said : text.withReason(said, entry.reason)
    },
  }
}
