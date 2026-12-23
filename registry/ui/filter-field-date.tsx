"use client"

import { DatePicker } from "@/components/ui/date-picker"
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import type { FilterControlProps } from "@/components/ui/filter-field"
import { type DateRange, FilterFieldKind } from "@/lib/filter-schema"
import { stringOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const legendClassName = "text-body-sm font-medium"
const quieterThanLegendClassName = "font-normal text-muted-foreground"

function dateText(value: unknown) {
  if (typeof value === "string") return value.slice(0, 10)
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return value === undefined || value === null ? null : stringOf(value).slice(0, 10)
}

function DateControl({ field, value, onValueChange, labels, className, locale }: FilterControlProps) {
  if (field.kind === FilterFieldKind.date) {
    return (
      <Field className={className}>
        <FieldLabel>{field.label}</FieldLabel>
        <DatePicker
          locale={locale}
          clearable
          hint={false}
          value={dateText(value)}
          onValueChange={(next) => {
            onValueChange(typeof next === "string" ? next : undefined)
          }}
        />
      </Field>
    )
  }
  const range = (value ?? {}) as DateRange
  const set = (patch: DateRange) => {
    const next = { ...range, ...patch }
    onValueChange(next.from === undefined && next.to === undefined ? undefined : next)
  }
  return (
    <FieldSet className={cn("@container gap-items", className)}>
      <FieldLegend className={legendClassName}>{field.label}</FieldLegend>
      <div className="grid gap-items @sm:grid-cols-2">
        <Field className="min-w-0">
          <FieldLabel className={quieterThanLegendClassName}>{labels.from}</FieldLabel>
          <DatePicker
            locale={locale}
            clearable
            hint={false}
            value={dateText(range.from)}
            onValueChange={(next) => {
              set({ from: typeof next === "string" ? next : undefined })
            }}
          />
        </Field>
        <Field className="min-w-0">
          <FieldLabel className={quieterThanLegendClassName}>{labels.to}</FieldLabel>
          <DatePicker
            locale={locale}
            clearable
            hint={false}
            value={dateText(range.to)}
            onValueChange={(next) => {
              set({ to: typeof next === "string" ? next : undefined })
            }}
          />
        </Field>
      </div>
    </FieldSet>
  )
}

export default DateControl
