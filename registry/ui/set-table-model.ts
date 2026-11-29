import { clamp, decimalsOf, formatNumber, parseNumber, roundTo } from "@ui-sdk/core/number"

type SetTableValues = Record<string, number | null>

type SetTableSet = {
  id: string
  /** A key of the table's `kinds`. */
  kind?: string
  values: SetTableValues
  done: boolean
  /** What was done last time, shown under each cell; `repeat` copies it. */
  previous?: SetTableValues
}

type SetTableColumn = {
  id: string
  label: string
  unit?: string
  /** A typed value below it is raised to it when the edit ends, as in NumberInput. */
  min?: number
  /** A typed value above it is lowered to it when the edit ends, as in NumberInput. */
  max?: number
  /** How far the step buttons and the arrow keys move; typed values don't snap to it. 1 by default. */
  step?: number
  /** A set can be done without a value here. */
  optional?: boolean
  /** The phone's keypad; `decimal` by default. */
  inputMode?: "numeric" | "decimal"
  /** `Intl.NumberFormat` options for the value; typing accepts the same format. */
  format?: Intl.NumberFormatOptions
}

type SetTableDraft = { id: string; column: string; text: string }

/** A removed set and where it was. */
type SetTableRemoved = { set: SetTableSet; before: string | undefined; after: string | undefined; index: number }

const MAX_DECIMALS = 6

const formatOf = (column: SetTableColumn): Intl.NumberFormatOptions => ({
  useGrouping: false,
  maximumFractionDigits: MAX_DECIMALS,
  ...column.format,
})

function formatCell(value: number | null | undefined, column: SetTableColumn, locale: string) {
  return value === null || value === undefined ? "" : formatNumber(value, locale, formatOf(column))
}

function decimalSeparator(locale: string) {
  return new Intl.NumberFormat(locale).formatToParts(1.5).find((part) => part.type === "decimal")?.value ?? "."
}

/**
 * Reads a typed number; `null` for an empty cell, `undefined` for text that isn't one. A phone's keypad types its region's
 * separator, which may not be the page's, so a lone dot or comma is a decimal one unless three digits follow the other.
 */
function parseCell(text: string, column: SetTableColumn, locale: string): number | null | undefined {
  const typed = text.trim().replace(/[.,]$/, "")
  if (typed === "") return text.trim() === "" ? null : undefined
  const separators = typed.match(/[.,]/g) ?? []
  const decimal = decimalSeparator(locale)
  const lone = separators.length === 1 ? separators[0] : undefined
  const grouped = /[.,]\d{3}$/.test(typed)
  const normal = lone !== undefined && lone !== decimal && !grouped ? typed.replace(lone, decimal) : typed
  const value = parseNumber(normal, locale, formatOf(column))
  return value === null ? undefined : value
}

function inBounds(value: number, column: SetTableColumn) {
  return clamp(value, column.min ?? Number.NEGATIVE_INFINITY, column.max ?? Number.POSITIVE_INFINITY)
}

function stepCell(value: number, direction: 1 | -1, column: SetTableColumn) {
  const step = column.step ?? 1
  const moved = roundTo(value + direction * step, Math.max(decimalsOf(value), decimalsOf(step)))
  return inBounds(moved, column)
}

function withValue(sets: readonly SetTableSet[], id: string, column: string, value: number | null): SetTableSet[] {
  return sets.map((set) => (set.id === id ? { ...set, values: { ...set.values, [column]: value } } : set))
}

/** The sets with the draft's number in its cell: the same list when it changes nothing. */
function withDraft(
  sets: readonly SetTableSet[],
  draft: SetTableDraft | null,
  columns: readonly SetTableColumn[],
  locale: string,
): readonly SetTableSet[] {
  if (!draft) return sets
  const set = sets.find((candidate) => candidate.id === draft.id)
  const column = columns.find((candidate) => candidate.id === draft.column)
  if (!set || !column) return sets
  const parsed = parseCell(draft.text, column, locale)
  if (parsed === undefined) return sets
  const value = parsed === null ? null : inBounds(parsed, column)
  return (set.values[column.id] ?? null) === value ? sets : withValue(sets, set.id, column.id, value)
}

function removedFrom(sets: readonly SetTableSet[], id: string): SetTableRemoved | undefined {
  const index = sets.findIndex((set) => set.id === id)
  const set = sets[index]
  return set && { set, before: sets[index - 1]?.id, after: sets[index + 1]?.id, index }
}

/** Where a removed set goes in the list as it is now: after its former previous neighbour, else before its next one. */
function placeOf(sets: readonly SetTableSet[], { before, after, index }: SetTableRemoved) {
  const previous = sets.findIndex((set) => set.id === before)
  if (previous !== -1) return previous + 1
  const next = sets.findIndex((set) => set.id === after)
  return next === -1 ? Math.min(index, sets.length) : next
}

/** The columns the set still needs a value in before it can be done. */
function missingColumns(set: SetTableSet, columns: readonly SetTableColumn[]) {
  return columns.filter((column) => !column.optional && (set.values[column.id] ?? null) === null)
}

/** The set with every value it had last time; the same one when nothing would change. */
function repeated(set: SetTableSet, columns: readonly SetTableColumn[]): SetTableSet {
  const values = { ...set.values }
  let changed = false
  for (const { id } of columns) {
    const value = set.previous?.[id] ?? null
    if (value === null || value === (values[id] ?? null)) continue
    values[id] = value
    changed = true
  }
  return changed ? { ...set, values } : set
}

function hasPrevious(set: SetTableSet, columns: readonly SetTableColumn[]) {
  return columns.some(({ id }) => (set.previous?.[id] ?? null) !== null)
}

const cellKey = (set: string, column: string) => JSON.stringify([set, column])

export {
  cellKey,
  formatCell,
  hasPrevious,
  inBounds,
  missingColumns,
  parseCell,
  placeOf,
  removedFrom,
  repeated,
  stepCell,
  withDraft,
  withValue,
}
export type { SetTableColumn, SetTableDraft, SetTableRemoved, SetTableSet, SetTableValues }
