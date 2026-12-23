"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import { createDatePickerController } from "@ui-sdk/react/date-picker"

import { CalendarMonths } from "@/components/ui/calendar"
import { DatePicker, DatePickerContent, DatePickerInput, DatePickerTrigger } from "@/components/ui/date-picker"
import {
  cellEditorClassName,
  ControlLayout,
  type CellEditorOpening,
  type CellEditorProps,
  type FieldControlProps,
} from "@/components/ui/field-parts"
import { dateLabels } from "@/components/ui/resource-kit"
import { cn } from "@/lib/utils"

export const layout = ControlLayout.text

export default function DateControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
}: FieldControlProps<string>) {
  const labels = useLabels(dataLabelsOf)
  return (
    <DatePicker
      value={value ?? null}
      onValueChange={(next) => {
        onChange(typeof next === "string" ? next : null)
      }}
      onBlur={onBlur}
      name={name}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={field.placeholder}
      labels={dateLabels(labels)}
    />
  )
}

type DateInCellProps = CellEditorProps & { controller: ReturnType<typeof createDatePickerController> }

function DateInCell({ controller, value, label, onChoose, onOpenChange }: DateInCellProps) {
  const labels = useLabels(dataLabelsOf)
  return (
    <DatePicker
      defaultValue={typeof value === "string" && value !== "" ? value.slice(0, 10) : null}
      controller={controller}
      onOpenChange={onOpenChange}
      onValueChange={(next) => {
        onChoose({ value: next })
      }}
    >
      <div
        className={cn(
          "flex items-center gap-inline rounded-control border border-input-strong focus-within:ring-1 focus-within:ring-ring",
          cellEditorClassName,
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

/** The day's calendar, open in a table's cell. */
export function openInCell(): CellEditorOpening {
  const controller = createDatePickerController()
  return {
    Editor: (props) => <DateInCell {...props} controller={controller} />,
    open: (press) => {
      controller.setOpen(true, press)
    },
  }
}
