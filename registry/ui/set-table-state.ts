import type { SetTableColumn, SetTableDraft, SetTableRemoved, SetTableSet } from "@/components/ui/set-table-model"
import type { SetTableOptions } from "@/components/ui/set-table-types"

type SetTableCell = { id: string; column: string }

type SetTableState = {
  sets: readonly SetTableSet[]
  columns: readonly SetTableColumn[]
  locale: string
  items: readonly { value: string; label: string }[]
  draft: SetTableDraft | null
  active: SetTableCell | null
  removed: SetTableRemoved | null
  missing: { id: string; columns: readonly string[] } | null
  /** Cells whose typed text isn't one number, kept as typed until it's fixed. */
  unreadable: readonly SetTableDraft[]
}

type SetTableView = Pick<SetTableState, "sets" | "columns" | "locale" | "active"> & {
  removed: SetTableRemoved | null
  /** The row whose tools show: the one being edited, else the first set still to do, else the last. */
  current: string | undefined
}

const none: readonly never[] = []

const rowName = (sets: readonly SetTableSet[], id: string, options: SetTableOptions) => {
  const index = sets.findIndex((set) => set.id === id)
  const kind = sets[index]?.kind
  const row = { id, number: index + 1, kind: kind === undefined ? undefined : options.kinds?.[kind] }
  return options.text?.row(row) ?? id
}

const synced = (options: SetTableOptions) => {
  const sets = options.sets ?? none
  return {
    sets,
    columns: options.columns ?? none,
    locale: options.locale ?? "en",
    items: sets.map(({ id }) => ({ value: id, label: rowName(sets, id, options) })),
  }
}

const openOffer = ({ removed, sets }: SetTableState) =>
  removed && !sets.some((set) => set.id === removed.set.id) ? removed : null

function currentRow({ sets, active }: SetTableState) {
  const editing = sets.find((set) => set.id === active?.id)
  return (editing ?? sets.find((set) => !set.done) ?? sets.at(-1))?.id
}

function steppedCell(state: SetTableState): SetTableCell | undefined {
  const id = currentRow(state)
  const column = state.columns.find((candidate) => candidate.id === state.active?.column) ?? state.columns[0]
  return id === undefined || column === undefined ? undefined : { id, column: column.id }
}

const withoutCell = (cells: readonly SetTableDraft[], { id, column }: SetTableCell) =>
  cells.filter((cell) => cell.id !== id || cell.column !== column)

export { currentRow, openOffer, rowName, steppedCell, synced, withoutCell }
export type { SetTableCell, SetTableState, SetTableView }
