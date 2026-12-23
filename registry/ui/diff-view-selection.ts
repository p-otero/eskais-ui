import type { GridCell, GridFocusReason } from "@ui-sdk/core"

import {
  DiffLayout,
  DiffRowKind,
  type DiffDocument,
  type DiffRow,
  type DiffViewFile,
} from "@/components/ui/diff-view-model"
import { type DiffLine, DiffLineKind } from "@/lib/diff-types"
import { ChangeReason } from "@/lib/change-reason"

export const DiffSide = {
  old: "old",
  new: "new",
} as const
export type DiffSide = (typeof DiffSide)[keyof typeof DiffSide]
type DiffLineRef = { side: DiffSide; line: number }
type DiffLineSelection = { path: string; start: DiffLineRef; end: DiffLineRef; lines: readonly DiffLine[] }
type SelectReason =
  | typeof ChangeReason.itemPress
  | typeof ChangeReason.listNavigation
  | typeof ChangeReason.escapeKey
  | typeof ChangeReason.imperative
type SelectHandler = (selection: DiffLineSelection | null, reason: SelectReason, event?: Event) => boolean

type SelectionSource = {
  doc: () => DiffDocument
  files: () => readonly DiffViewFile[]
  layout: () => DiffLayout
  selected: () => readonly string[]
  setSelected: (keys: readonly string[]) => void
}

const lineRow = (
  row: DiffRow | undefined,
): row is Extract<DiffRow, { kind: typeof DiffRowKind.line | typeof DiffRowKind.pair }> =>
  row?.kind === DiffRowKind.line || row?.kind === DiffRowKind.pair

function lineAt(row: DiffRow, col: number): DiffLine | undefined {
  if (row.kind === DiffRowKind.line) return row.line
  if (row.kind === DiffRowKind.pair) return col === 0 ? row.left : row.right
  return undefined
}

function refOf(line: DiffLine, col: number, layout: DiffLayout): DiffLineRef {
  const side: DiffSide =
    layout === DiffLayout.split ? (col === 0 ? "old" : "new") : line.kind === DiffLineKind.removed ? "old" : "new"
  return { side, line: (side === DiffSide.old ? line.oldLine : line.newLine) ?? line.oldLine ?? 0 }
}

function pressedLeftOfCode(event: Event | undefined) {
  if (!(event instanceof MouseEvent) || !(event.target instanceof Element)) return false
  const code = event.target.closest('[role="gridcell"]')?.querySelector('[data-slot="diff-view-code"]')
  return Boolean(code && event.clientX < code.getBoundingClientRect().left)
}

const refuseNothing: SelectHandler = () => false

/**
 * A range stays in one file and on one side. The anchor is kept by row key, so expanding a gap above it doesn't move
 * the range.
 */
function createLineSelection(source: SelectionSource) {
  let anchor: { key: string; col: number } | null = null
  let handler = refuseNothing

  const indexOfKey = (key: string) => source.doc().rows.findIndex((row) => row.key === key)

  function select(from: GridCell | null, to: GridCell | null, extend: boolean, reason: SelectReason, event?: Event) {
    if (!to) {
      anchor = null
      if (source.selected().length === 0 || handler(null, reason, event)) return
      source.setSelected([])
      return
    }
    const { rows } = source.doc()
    const anchorRow = extend && anchor ? indexOfKey(anchor.key) : -1
    const start = anchorRow >= 0 ? anchorRow : (from?.row ?? to.row)
    const target = rows[to.row]
    const first = rows[start]
    if (!target || !first || first.file !== target.file) return
    const col = to.col
    const [low, high] = start <= to.row ? [start, to.row] : [to.row, start]
    const keys: string[] = []
    const lines: DiffLine[] = []
    for (let index = low; index <= high; index++) {
      const row = rows[index]
      const line = row && lineRow(row) ? lineAt(row, col) : undefined
      if (!row || !line) continue
      keys.push(`${row.key}#${String(col)}`)
      lines.push(line)
    }
    if (lines.length === 0) return
    const layout = source.layout()
    const selection: DiffLineSelection = {
      path: source.files()[target.file]!.path,
      start: refOf(lines[0]!, col, layout),
      end: refOf(lines.at(-1)!, col, layout),
      lines,
    }
    if (handler(selection, reason, event)) return
    if (anchorRow < 0) anchor = { key: first.key, col }
    source.setSelected(keys)
  }

  return {
    select,
    onSelect: (next: SelectHandler) => {
      handler = next
    },
    moved: (cell: GridCell, from: GridCell | null, shift: boolean, reason: GridFocusReason, event?: Event) => {
      if (shift) select(from, cell, true, reason === ChangeReason.itemPress ? "item-press" : "list-navigation", event)
      else if (reason === ChangeReason.itemPress && pressedLeftOfCode(event))
        select(cell, cell, false, "item-press", event)
    },
  }
}

export { createLineSelection, lineAt, lineRow }
export type { DiffLineRef, DiffLineSelection, SelectHandler, SelectReason }
