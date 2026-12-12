"use client"

import { FieldKind, type ResolvedField } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { Button } from "@ui-sdk/react/button"
import { createComboboxController } from "@ui-sdk/react/combobox"
import { createDatePickerController } from "@ui-sdk/react/date-picker"
import { createSelectController } from "@ui-sdk/react/select"
import {
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react"
import { flushSync } from "react-dom"

import { CalendarMonths } from "@/components/ui/calendar"
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "@/components/ui/date-picker"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { dateLabels, embeddedTitles } from "@/components/ui/resource-kit"
import { Select } from "@/components/ui/select"
import { useFieldOptions } from "@/components/ui/use-field-options"
import { stringOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const atRestClassName =
  "inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-control px-inline py-px text-start outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-default aria-disabled:hover:bg-transparent data-pending:text-muted-foreground"

const editorClassName = "h-control-sm min-h-0 w-full bg-popover px-inline py-0 text-body"

const reasonsToLeaveTheCell: ReadonlySet<string> = new Set(["outside-press", "focus-out"])

type Choice = { value: unknown; label?: string | undefined }

function createOpening(kind: FieldKind): Opening {
  if (kind === FieldKind.date) return { date: createDatePickerController() }
  if (kind === FieldKind.resource) return { record: createComboboxController() }
  return { select: createSelectController() }
}

type Opening = {
  date?: ReturnType<typeof createDatePickerController>
  record?: ReturnType<typeof createComboboxController<string>>
  select?: ReturnType<typeof createSelectController<string>>
}

type EditorProps<T> = {
  opening: Opening
  field: ResolvedField<T>
  row: T
  value: unknown
  /** The title of a record chosen a moment ago, until the row brings it. */
  shown?: string | undefined
  label: string
  onChoose: (choice: Choice) => void
  onOpenChange: (open: boolean, details: { reason: string }) => void
}

function SelectEditor<T>({ opening, field, value, label, onChoose, onOpenChange }: EditorProps<T>) {
  const { labels } = useDataLayer()
  const { options } = useFieldOptions(field.options)
  return (
    <Select
      options={options}
      value={value === undefined || value === null ? null : stringOf(value)}
      controller={opening.select}
      onOpenChange={onOpenChange}
      onValueChange={(next) => {
        onChoose({ value: next, label: options.find((option) => option.value === next)?.label ?? labels.notSet })
      }}
      {...(field.required ? {} : { emptyOption: labels.notSet })}
      aria-label={label}
      triggerProps={{ className: editorClassName }}
    />
  )
}

function DateEditor<T>({ opening, value, label, onChoose, onOpenChange }: EditorProps<T>) {
  const { labels } = useDataLayer()
  return (
    <DatePicker
      defaultValue={typeof value === "string" && value !== "" ? value.slice(0, 10) : null}
      controller={opening.date}
      onOpenChange={onOpenChange}
      onValueChange={(next) => {
        onChoose({ value: next })
      }}
    >
      <div
        className={cn(
          "flex items-center gap-inline rounded-control border border-input-strong focus-within:ring-2 focus-within:ring-ring",
          editorClassName,
        )}
      >
        <DatePickerInput aria-label={label} />
        <DatePickerTrigger aria-label={label} tooltip={false} className="size-5" />
      </div>
      <DatePickerContent>
        <CalendarMonths labels={dateLabels(labels)} />
      </DatePickerContent>
    </DatePicker>
  )
}

function RecordEditor<T>({ opening, field, row, value, shown, label, onChoose, onOpenChange }: EditorProps<T>) {
  const target = field.resource?.()
  if (target === undefined) return null
  const id = value === undefined || value === null ? undefined : target.idKey(value)
  const titles = embeddedTitles(field, row) ?? (id === undefined ? {} : { [id]: shown ?? id })
  return (
    <ResourceCombobox
      resource={target}
      value={value}
      controller={opening.record}
      onOpenChange={onOpenChange}
      onValueChange={(next: unknown, change) => {
        onChoose({ value: next, label: next === null ? undefined : change?.labels[target.idKey(next)] })
      }}
      valueLabels={titles}
      aria-label={label}
      className={editorClassName}
    />
  )
}

function ChoiceEditor<T>(props: EditorProps<T>) {
  switch (props.field.kind) {
    case FieldKind.date:
      return <DateEditor {...props} />
    case FieldKind.resource:
      return <RecordEditor {...props} />
    default:
      return <SelectEditor {...props} />
  }
}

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
  const [editing, setEditing] = useState<Opening>()
  const returnFocus = useRef(false)
  const open = (event: ReactMouseEvent | ReactKeyboardEvent) => {
    if (refused !== undefined) return
    const opening = createOpening(field.kind)
    flushSync(() => {
      setEditing(opening)
    })
    const press = { reason: "trigger-press", event: event.nativeEvent } as const
    const controller = opening.date ?? opening.record ?? opening.select
    controller?.setOpen(true, press)
    opening.record?.focus()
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
            <ChoiceEditor
              opening={editing}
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
            title={refused}
            data-pending={pending === undefined ? undefined : ""}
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
