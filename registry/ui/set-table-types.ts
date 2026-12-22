import type { ChangeDetails } from "@ui-sdk/core"

import type { SetTableColumn, SetTableSet } from "@/components/ui/set-table-model"

export const SetTableChangeReason = {
  edit: "edit",
  done: "done",
  add: "add",
  remove: "remove",
  undo: "undo",
  repeat: "repeat",
} as const
export type SetTableChangeReason = (typeof SetTableChangeReason)[keyof typeof SetTableChangeReason]

export const SetTableFocusSlot = {
  offer: "offer",
  done: "done",
  cell: "cell",
} as const
export type SetTableFocusSlot = (typeof SetTableFocusSlot)[keyof typeof SetTableFocusSlot]

/** `id` is the set that was edited, done, added, removed, brought back or repeated. */
type SetTableChangeDetails = ChangeDetails<SetTableChangeReason> & { id: string }

/** A set as its texts name it: its place from 1, and its kind's label. */
type SetTableRowName = { id: string; number: number; kind?: string }

type SetTableText = {
  /** The first column's header, like "Set". */
  set: string
  /** The last column's header, read only by screen readers. */
  done: string
  /** Names a row, like "Set 2" or "Set 1, warm-up". */
  row: (row: SetTableRowName) => string
  /** Names a cell from its row's name and its column's label, like "Set 2, weight". */
  cell: (row: string, column: string) => string
  /** Names a row's checkbox, like "Set 2, done". */
  complete: (row: string) => string
  /** Describes a cell with last time's value, like "Previous: 80 kg". */
  previous: (value: string) => string
  /** The button that fills the row with last time's values. */
  repeat: string
  /** Names a step button from its cell's name. */
  increase: (cell: string) => string
  decrease: (cell: string) => string
  /** The button that adds a set. */
  add: string
  /** Names the remove button, like "Remove set 2". */
  remove: (row: string) => string
  /** What an agent's person is asked before a set is removed, like "Removes a set and its values". */
  removeConfirm: string
  /** Shown in the removed row's place, and announced. */
  removed: (row: string) => string
  /** The button that brings the removed set back. */
  undo: string
  /** Announced once a set is added. */
  added: (row: string) => string
  /** Announced once a removed set is back. */
  restored: (row: string) => string
  /** Announced when a set can't be done yet, with the labels of the columns it needs. */
  missing: (row: string, columns: readonly string[]) => string
  /** Announced when a cell's text could be two numbers or none, like "Set 2, weight: enter a number like 1,234.5". */
  unreadable?: (cell: string, example: string) => string
}

type SetTableOptions = {
  sets?: readonly SetTableSet[]
  columns?: readonly SetTableColumn[]
  /** Always gets the full new list. */
  onSetsChange?: (sets: SetTableSet[], details: SetTableChangeDetails) => void
  /** Makes the set `add` appends, with an id of its own, from the last one. */
  createSet?: (previousSet: SetTableSet | undefined) => SetTableSet
  kinds?: Readonly<Record<string, string>>
  locale?: string
  text?: SetTableText
}

export type { SetTableChangeDetails, SetTableOptions, SetTableRowName, SetTableText }
