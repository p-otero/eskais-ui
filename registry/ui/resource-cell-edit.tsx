"use client"

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { InlineEdit } from "@/components/ui/inline-edit"
import { toast } from "@/components/ui/toast"
import type { CellEditor } from "@/components/ui/resource-cell-editor"
import { isElementOf } from "@/lib/narrow"

type ResourceCellLabels = {
  /** Read by screen readers on an editable cell: how to start editing. */
  hint: string
}

const resourceCellLabels: ResourceCellLabels = {
  hint: "Press Enter or F2 to edit",
}

const cellSelector = "[data-resource-cell]:not([data-disabled])"

function siblingCell(from: HTMLElement, back: boolean) {
  const table = from.closest("table")
  if (!table) return undefined
  const cells = [...table.querySelectorAll<HTMLElement>(cellSelector)]
  const next = cells[cells.indexOf(from) + (back ? -1 : 1)]
  return next?.querySelector<HTMLElement>("button") ?? undefined
}

type ResourceCellEditProps<T> = {
  editor: CellEditor<T>
  row: T
  column: { key: string; label: string }
  /** Names the record in the cell's name: "Name, Ada Lovelace". */
  title: string
  labels: ResourceCellLabels
  /** The cell as it reads at rest. */
  children: ReactNode
}

/**
 * A table cell that edits in place: Enter or F2 (or typing) opens the field, Enter saves, Escape puts the value back
 * and Tab saves and moves to the next editable cell. The save shows at once and goes back if the service refuses it,
 * with why in a toast. A session that can't update the record gets the cell disabled, described by the reason.
 */
function ResourceCellEdit<T>({ editor, row, column, title, labels, children }: ResourceCellEditProps<T>) {
  const [pending, setPending] = useState<string>()
  const refusedTyping = useRef(false)
  const checked = editor.check(row, column.key)
  if (!checked.field && !checked.shown) return children
  const label = `${column.label}, ${title}`
  if (!checked.field)
    return (
      <InlineEdit
        label={label}
        value={editor.text(row, column.key)}
        disabled
        editButton={false}
        labels={{ hint: checked.reason }}
        title={checked.reason}
        data-resource-cell=""
        className="-mx-inline"
      >
        {children}
      </InlineEdit>
    )
  const { field } = checked
  const commit = (text: string) => {
    setPending(text)
    editor
      .save(row, column.key, editor.parse(field, text))
      .catch((error: unknown) => {
        toast.error(error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        setPending(undefined)
      })
  }
  const moveOnTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const refused = refusedTyping.current
    refusedTyping.current = false
    if (event.key !== "Tab" || !isElementOf(event.target, "HTMLInputElement") || refused) return
    const next = siblingCell(event.currentTarget, event.shiftKey)
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return (
    <InlineEdit
      label={label}
      value={editor.text(row, column.key)}
      editButton={false}
      labels={{ hint: labels.hint }}
      validate={(text) => {
        const issue = editor.issue(field, text)
        refusedTyping.current = issue !== undefined
        if (issue !== undefined) toast.error(issue)
        return issue === undefined
      }}
      onValueChange={(text, details) => {
        if (!details.canceled) commit(text)
      }}
      onKeyDown={moveOnTab}
      data-resource-cell=""
      data-pending={pending === undefined ? undefined : ""}
      className="-mx-inline data-pending:text-muted-foreground"
    >
      {pending ?? children}
    </InlineEdit>
  )
}

/**
 * A table column's cell: `render` draws the column as it reads at rest, inside a `ResourceCellEdit` when the editor
 * edits it (without its link, since the cell itself is the control).
 */
function editableCell<T, Column extends { key: string; label: string; link?: boolean }>(
  cell: Omit<ResourceCellEditProps<T>, "editor" | "column" | "children"> & {
    editor: CellEditor<T> | undefined
    column: Column
  },
  render: (column: Column) => ReactNode,
) {
  const { editor, column } = cell
  if (editor?.keys.has(column.key) !== true) return render(column)
  return (
    <ResourceCellEdit {...cell} editor={editor}>
      {render({ ...column, link: false })}
    </ResourceCellEdit>
  )
}

export { ResourceCellEdit, editableCell, resourceCellLabels }
export type { ResourceCellEditProps, ResourceCellLabels }
