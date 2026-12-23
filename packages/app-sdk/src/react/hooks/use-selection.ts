"use client"

import { defineController } from "../../controller/controller.ts"
import { isNumber, isRecord, isString } from "../../core/guards.ts"
import { useController } from "./use-controller.ts"

type RowId = string | number

export type UseSelectionOptions<Row> = {
  /** The row's id. Default its `id`. */
  id?: (row: Row) => RowId
}

/** The rows chosen among the ones given: for checkboxes of your own, a bulk action's target and its `selection`. */
export type SelectionState<Row> = {
  /** The chosen ids, also those of rows no longer given (another page). */
  ids: readonly string[]
  /** The chosen rows among the ones given, in their order. */
  rows: readonly Row[]
  /** Every row given is chosen, and there is one. */
  all: boolean
  /** Some of the rows given are chosen, not all: the header checkbox's mixed state. */
  some: boolean
  has(row: Row): boolean
  toggle(row: Row): void
  /** Chooses every row given, or none when all of them are. */
  toggleAll(): void
  /** Chooses these ids alone: what a bulk action calls with the rows that failed. */
  select(ids: readonly RowId[]): void
  clear(): void
}

const ownId = (row: unknown): RowId => {
  const id = isRecord(row) ? row.id : undefined
  return isString(id) || isNumber(id) ? id : ""
}

function createSelection() {
  return defineController(
    (context) => {
      const chosen = context.state<readonly string[]>([])
      return {
        read: () => chosen.get(),
        actions: {
          set: (ids: readonly RowId[]) => {
            chosen.set([...new Set(ids.map(String))])
          },
          toggle: (keys: readonly string[]) => {
            if (keys.length === 0) return
            chosen.update((previous) =>
              keys.every((key) => previous.includes(key))
                ? previous.filter((id) => !keys.includes(id))
                : [...new Set([...previous, ...keys])],
            )
          },
        },
      }
    },
    { autoStart: false, name: "selection" },
  )
}

/**
 * The rows a person chose in a table of your own, with no `DataLayer` and no block: `toggle`, `toggleAll` and the
 * header's `all` and `some`. Its `select` is what `useBulkAction(action, { selection })` takes, so the rows that failed
 * stay chosen.
 */
export function useSelection<Row extends { id: RowId }>(
  rows: readonly Row[],
  options?: UseSelectionOptions<Row>,
): SelectionState<Row>
export function useSelection<Row>(
  rows: readonly Row[],
  options: UseSelectionOptions<Row> & { id: (row: Row) => RowId },
): SelectionState<Row>
export function useSelection<Row>(rows: readonly Row[], options: UseSelectionOptions<Row> = {}): SelectionState<Row> {
  const { state: ids, actions } = useController(createSelection)
  const idOf = options.id ?? ownId
  const keyOf = (row: Row) => String(idOf(row))
  const picked = new Set(ids)
  const chosen = rows.filter((row) => picked.has(keyOf(row)))
  const all = rows.length > 0 && chosen.length === rows.length
  const some = chosen.length > 0 && !all
  return {
    ids,
    rows: chosen,
    all,
    some,
    has: (row) => picked.has(keyOf(row)),
    toggle: (row) => {
      actions.toggle([keyOf(row)])
    },
    toggleAll: () => {
      actions.toggle(rows.map(keyOf))
    },
    select: actions.set,
    clear: () => {
      actions.set([])
    },
  }
}
