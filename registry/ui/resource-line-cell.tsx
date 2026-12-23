"use client"

import { FieldKind, type ResolvedField } from "@eskais/app-sdk"
import type { ReactElement } from "react"

import { FieldFormControl } from "@/components/ui/field-form-control"
import { FormField } from "@/components/ui/form"
import { loadedControl } from "@/components/ui/use-field-controls"

type Line = Record<string, unknown>
type Column = ResolvedField<Line>

type LineCellProps = {
  column: Column
  /** The cell's path in the form's values: `lines.0.quantity`. */
  name: string
  label: string
  /** Where the column's heading already says it: the label and the description are for screen readers alone. */
  headed: boolean
  readOnly: boolean
  /** The line's, for an amount. */
  currency: string | undefined
  /** The saved record the line is in. */
  record: unknown
  /** The form's own control for the cell, over the column's. */
  control: ReactElement | undefined
}

const isAmount = (column: Column) => column.kind === FieldKind.number || column.kind === FieldKind.currency

/** One value of a line, in the control of its column's field. */
function LineCell({ column, name, label, headed, readOnly, currency, record, control }: LineCellProps) {
  const className = headed
    ? "[&>[data-slot=field-description]]:sr-only [&>[data-slot=field-label]]:sr-only"
    : "min-w-0 flex-1"
  if (control)
    return (
      <FormField name={name} label={label} description={column.description} className={className}>
        {control}
      </FormField>
    )
  return (
    <FieldFormControl
      field={{ ...column, key: name, label }}
      module={loadedControl(column)}
      row={undefined}
      record={record}
      readOnly={readOnly}
      currency={currency}
      inLine
      className={className}
    />
  )
}

export { isAmount, LineCell }
export type { Column, Line }
