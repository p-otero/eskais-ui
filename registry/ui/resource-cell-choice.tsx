"use client"

import { dataLabelsOf, type ResolvedField } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { Button } from "@ui-sdk/react/button"
import { useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react"
import { flushSync } from "react-dom"

import {
  CellPressReason,
  controlOf,
  type CellEditorOpening,
  type FieldControlModule,
} from "@/components/ui/field-parts"
import { toast } from "@/components/ui/toast"
import { ControlTooltip } from "@/components/ui/tooltip"
import { LazyStatus, preloadOn, statusOf } from "@/components/ui/use-lazy-module"

// Spec: a cell's value reads as text, not a button: no hit area beyond the row, no press shift. On a touch screen the
// cell grows to a finger's height, as the rows it stacks in can't overlap.
const atRestClassName =
  "inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-control px-inline py-px text-start outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:hover:bg-transparent data-pending:text-muted-foreground pointer-coarse:min-h-(--control-height-touch)"

const reasonsToLeaveTheCell: ReadonlySet<string> = new Set(["outside-press", "focus-out"])

type Choice = { value: unknown; label?: string | undefined }

type ResourceCellChoiceProps<T> = {
  field: ResolvedField<T>
  row: T
  value: unknown
  /** "Status, Ada Lovelace". */
  label: string
  hint: string
  /** Why nobody can edit the cell. */
  refused?: string | undefined
  /** What the cell shows until the row brings the choice: a picked record's title. */
  pending?: string | undefined
  onChoose: (choice: Choice) => void
  children: ReactNode
}

/**
 * A cell that edits by choosing: a press, Enter or F2 opens the field's own list, calendar or search in place, a
 * choice saves and Escape leaves the value as it was. The focus goes back to the cell.
 */
function ResourceCellChoice<T>({
  field,
  row,
  value,
  label,
  hint,
  refused,
  pending,
  onChoose,
  children,
}: ResourceCellChoiceProps<T>) {
  const id = useId()
  const labels = useLabels(dataLabelsOf)
  const control = controlOf(field.ui)
  const [editing, setEditing] = useState<CellEditorOpening>()
  const returnFocus = useRef(false)
  const openWith = (module: FieldControlModule | undefined, event: Event) => {
    const opening = module?.openInCell?.()
    if (opening === undefined) return
    flushSync(() => {
      setEditing(opening)
    })
    opening.open({ reason: CellPressReason.trigger, event })
  }
  const open = ({ nativeEvent }: MouseEvent | KeyboardEvent) => {
    if (refused !== undefined || control === undefined) return
    if (statusOf([control]) === LazyStatus.ready) {
      openWith(control.loaded(), nativeEvent)
      return
    }
    control.load().then(
      (module) => {
        openWith(module, nativeEvent)
      },
      () => {
        toast.error(labels.failed)
      },
    )
  }
  const close = (back: boolean) => {
    returnFocus.current = back
    setEditing(undefined)
  }
  return (
    <div data-slot="resource-cell-choice" data-resource-cell="" className="relative -mx-inline flex min-w-0">
      {editing ? (
        <>
          <span className="invisible min-w-0 truncate px-inline py-px">{pending ?? children}</span>
          <div className="absolute start-0 top-1/2 z-10 w-full min-w-44 -translate-y-1/2">
            <editing.Editor
              field={field}
              row={row}
              value={value}
              shown={pending}
              label={label}
              onChoose={(choice) => {
                close(true)
                onChoose(choice)
              }}
              onOpenChange={(opened, details) => {
                if (!opened) close(!reasonsToLeaveTheCell.has(details.reason))
              }}
            />
          </div>
        </>
      ) : (
        <>
          <ControlTooltip reason={refused} iconOnly={false}>
            <Button
              ref={(button: HTMLButtonElement | null) => {
                if (!button || !returnFocus.current) return
                returnFocus.current = false
                button.focus()
              }}
              aria-labelledby={`${id}-label ${id}-value`}
              aria-describedby={`${id}-hint`}
              disabled={refused !== undefined}
              focusableWhenDisabled
              data-pending={pending === undefined ? undefined : ""}
              {...(control === undefined ? {} : preloadOn(control))}
              onClick={open}
              onKeyDown={(event) => {
                if (event.key !== "F2") return
                event.preventDefault()
                open(event)
              }}
              className={atRestClassName}
            >
              <span id={`${id}-value`} className="min-w-0 truncate">
                {pending ?? children}
              </span>
            </Button>
          </ControlTooltip>
          <span id={`${id}-label`} hidden>
            {label}
          </span>
          <span id={`${id}-hint`} hidden>
            {refused ?? hint}
          </span>
        </>
      )}
    </div>
  )
}

export { ResourceCellChoice }
export type { ResourceCellChoiceProps }
