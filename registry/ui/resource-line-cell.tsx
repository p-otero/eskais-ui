"use client"

import { FieldKind, numberStep, shownField, type Option, type ResolvedField } from "@eskais/app-sdk"
import type { ReactElement, ReactNode } from "react"

import { FormField } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { ResourceCombobox } from "@/components/ui/resource-combobox"
import { bindingOf, numberKeypad, renderOwn } from "@/components/ui/resource-field-binding"
import { Select } from "@/components/ui/select"
import { useFieldOptions } from "@/components/ui/use-field-options"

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
  /** The form's own control for the cell, over the column's. */
  control: ReactElement | undefined
}

const isAmount = (column: Column) => column.kind === FieldKind.number || column.kind === FieldKind.currency

function controlOf(
  column: Column,
  options: readonly Option[],
  readOnly: boolean,
  currency: string | undefined,
): ReactElement {
  const { placeholder } = column
  if (isAmount(column)) {
    const shown = shownField({ ...column, currency })
    return (
      <NumberInput min={shown.min} max={shown.max} step={numberStep(shown)} snap={false} readOnly={readOnly}>
        <NumberInputGroup>
          <NumberInputControl placeholder={placeholder} inputMode={numberKeypad(shown)} className="w-0 text-end" />
        </NumberInputGroup>
      </NumberInput>
    )
  }
  const multiple = column.multiple || undefined
  const target = column.kind === FieldKind.resource ? column.resource?.() : undefined
  if (target)
    return (
      <ResourceCombobox
        resource={target}
        create={column.create}
        multiple={multiple}
        placeholder={placeholder}
        disabled={readOnly}
      />
    )
  if (column.kind === FieldKind.select || column.kind === FieldKind.radio)
    return <Select size="sm" options={options} multiple={multiple} placeholder={placeholder} disabled={readOnly} />
  return <Input readOnly={readOnly} placeholder={placeholder} />
}

function lineField(
  { column, name, label, headed, readOnly, currency, control }: LineCellProps,
  options: readonly Option[],
) {
  const field = {
    name,
    label,
    description: column.description,
    className: headed
      ? "[&>[data-slot=field-description]]:sr-only [&>[data-slot=field-label]]:sr-only"
      : "min-w-0 flex-1",
  }
  if (control) return <FormField {...field}>{control}</FormField>
  if (column.render) return <FormField {...field} render={(state) => renderOwn(column, state)} />
  return (
    <FormField {...field} {...bindingOf(column, currency)}>
      {controlOf(column, options, readOnly, currency)}
    </FormField>
  )
}

const noOptions: readonly Option[] = []

function WithLoadedOptions({
  column,
  children,
}: {
  column: Column
  children: (options: readonly Option[]) => ReactNode
}) {
  return children(useFieldOptions(column.options).options)
}

/** One value of a line, as its column declares it: its own `render`, its options, its control. */
function lineCell(props: LineCellProps) {
  const { options } = props.column
  if (typeof options !== "function") return lineField(props, options ?? noOptions)
  return <WithLoadedOptions column={props.column}>{(loaded) => lineField(props, loaded)}</WithLoadedOptions>
}

export { isAmount, lineCell }
export type { Column, Line }
