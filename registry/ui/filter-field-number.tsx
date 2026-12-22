"use client"

import { useState } from "react"

import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import type { FilterControlProps } from "@/components/ui/filter-field"
import { NumberBox } from "@/components/ui/filter-field-number-box"
import { Select } from "@/components/ui/select"
import { FilterFieldKind, isNumberFilter, type NumberOp } from "@/lib/filter-schema"
import { cn } from "@/lib/utils"

const legendClassName = "text-body-sm font-medium"
const quieterThanLegendClassName = "font-normal text-muted-foreground"

const defaultOperators: readonly (NumberOp | "between")[] = ["eq", "gte", "lte", "between"]

function NumberControl({ field, value, onValueChange, onSubmit, labels, className, locale }: FilterControlProps) {
  const current = isNumberFilter(value) ? value : undefined
  const operators = field.kind === FilterFieldKind.number ? (field.operators ?? defaultOperators) : defaultOperators
  const [op, setOp] = useState<NumberOp | "between">(current?.op ?? operators[0] ?? "eq")
  const [rangeEndsTyped, setRangeEndsTyped] = useState<{ min?: number; max?: number }>(() =>
    current?.op === "between" ? { min: current.min, max: current.max } : {},
  )
  if (field.kind !== FilterFieldKind.number) return null
  const single = current && current.op !== "between" ? current.value : undefined
  const range = current?.op === "between" ? current : rangeEndsTyped
  const setSingle = (next: number | undefined) => {
    onValueChange(next === undefined ? undefined : { op: op === "between" ? "eq" : op, value: next })
  }
  const setRange = (min: number | undefined, max: number | undefined) => {
    setRangeEndsTyped({ min, max })
    onValueChange(min === undefined || max === undefined ? undefined : { op: "between", min, max })
  }
  const comparisonBesideValue = op !== "between"
  return (
    <FieldSet className={cn("@container gap-items", className)}>
      <FieldLegend className={legendClassName}>{field.label}</FieldLegend>
      <div className={cn("flex flex-col gap-items", comparisonBesideValue && "@xs:flex-row")}>
        {operators.length > 1 && (
          <Field className="min-w-0 flex-1">
            <FieldLabel className={quieterThanLegendClassName}>{labels.comparison}</FieldLabel>
            <Select
              options={operators.map((operator) => ({ value: operator, label: labels.operators[operator] }))}
              value={op}
              onValueChange={(next) => {
                if (!next) return
                setOp(next)
                if (next === "between") {
                  onValueChange(undefined)
                  return
                }
                const kept = single ?? range.min
                if (kept !== undefined) onValueChange({ op: next, value: kept })
              }}
            />
          </Field>
        )}
        {op === "between" ? (
          <div className="flex gap-items">
            <NumberBox
              locale={locale}
              label={labels.min}
              value={range.min}
              field={field}
              onSubmit={onSubmit}
              onChange={(min) => {
                setRange(min, range.max)
              }}
            />
            <NumberBox
              locale={locale}
              label={labels.max}
              value={range.max}
              field={field}
              onSubmit={onSubmit}
              onChange={(max) => {
                setRange(range.min, max)
              }}
            />
          </div>
        ) : (
          <NumberBox
            locale={locale}
            label={labels.value}
            value={single}
            field={field}
            onSubmit={onSubmit}
            onChange={setSingle}
          />
        )}
      </div>
    </FieldSet>
  )
}

export default NumberControl
