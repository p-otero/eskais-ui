"use client"

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import { InlineEdit } from "@/components/ui/inline-edit"
import { toast } from "@/components/ui/toast"
import { ResourceCellChoice } from "@/components/ui/resource-cell-choice"
import { cellsForAgents, createCellEditor, type CellEditor } from "@/components/ui/resource-cell-editor"
import { isElementOf, stringOf } from "@/lib/narrow"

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
  /** Read by screen readers: how to start editing. */
  hint: string
  /** The cell as it reads at rest. */
  children: ReactNode
}

type Pending<T> = {
  value: unknown
  label: string | undefined
  isPending: boolean
  /** The record as it was: the saved value stays shown until the table has a newer copy. */
  row: T
}

/**
 * A table cell that edits in place: Enter or F2 (or typing) opens the field, Enter saves, Escape puts the value back
 * and Tab saves and moves to the next editable cell. A choice, a date or a related record opens its list, calendar or
 * search. The save shows at once and goes back if the service refuses it, with why in a toast. A session that can't
 * update the record gets the cell disabled, described by the reason.
 */
function ResourceCellEdit<T>({ editor, row, column, title, hint, children }: ResourceCellEditProps<T>) {
  const [pending, setPending] = useState<Pending<T>>()
  const refusedTyping = useRef(false)
  const checked = editor.check(row, column.key)
  const field = editor.fieldOf(column.key)
  if (field === undefined || (!checked.field && !checked.shown)) return children
  const label = `${column.label}, ${title}`
  const refused = checked.reason
  const save = (value: unknown, shown: string | undefined) => {
    setPending({ value, label: shown, isPending: true, row })
    editor
      .save(row, column.key, value)
      .then(() => {
        setPending({ value, label: shown, isPending: false, row })
      })
      .catch((error: unknown) => {
        setPending(undefined)
        toast.error(error instanceof Error ? error.message : String(error))
      })
  }
  const ahead = pending !== undefined && (pending.isPending || pending.row === row)
  const accept = (text: string) => {
    const issue = editor.issue(field, row, text)
    if (issue !== undefined) toast.error(issue)
    return issue === undefined
  }
  if (editor.chooses(field)) {
    const value = editor.value(row, column.key)
    return (
      <ResourceCellChoice
        field={field}
        row={row}
        value={value}
        label={label}
        hint={hint}
        refused={refused}
        pending={pending && (ahead || editor.awaitsRecord(row, column.key, pending.value)) ? pending.label : undefined}
        onChoose={(choice) => {
          const text = choice.value === null || choice.value === undefined ? "" : stringOf(choice.value)
          if (text !== editor.text(row, column.key) && accept(text)) save(editor.parse(field, row, text), choice.label)
        }}
      >
        {children}
      </ResourceCellChoice>
    )
  }
  const moveOnTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const stays = refusedTyping.current
    refusedTyping.current = false
    if (event.key !== "Tab" || !isElementOf(event.target, "HTMLInputElement") || stays) return
    const next = siblingCell(event.currentTarget, event.shiftKey)
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  return (
    <InlineEdit
      label={label}
      value={editor.text(row, column.key)}
      disabled={refused !== undefined}
      editButton={false}
      labelInName
      labels={{ hint: refused ?? hint }}
      title={refused}
      validate={(text) => {
        const accepted = accept(text)
        refusedTyping.current = !accepted
        return accepted
      }}
      onValueChange={(text, details) => {
        if (!details.canceled) save(editor.parse(field, row, text), text)
      }}
      onKeyDown={moveOnTab}
      data-resource-cell=""
      data-pending={pending?.isPending === true ? "" : undefined}
      className="-mx-inline data-pending:text-muted-foreground"
    >
      {ahead ? pending.label : children}
    </InlineEdit>
  )
}

/**
 * A table column's cell: `render` draws the column as it reads at rest, inside a `ResourceCellEdit` when the editor
 * edits it, where it can hold no link since the cell itself is the control.
 */
function editableCell<T>(
  cell: Omit<ResourceCellEditProps<T>, "editor" | "column" | "children"> & {
    editor: CellEditor<T>
    column: { key: string; label: string }
  },
  render: (links: boolean) => ReactNode,
) {
  const { editor, column } = cell
  if (!editor.keys.has(column.key)) return render(true)
  return (
    <ResourceCellEdit {...cell} editor={editor}>
      {render(false)}
    </ResourceCellEdit>
  )
}

export { cellsForAgents, createCellEditor, ResourceCellEdit, editableCell }
export type { ResourceCellEditProps }
