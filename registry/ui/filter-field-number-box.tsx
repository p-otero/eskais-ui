import { useState } from "react"

import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import type { NumberField } from "@/lib/filter-schema"

const quieterThanLegendClassName = "font-normal text-muted-foreground"

function NumberBox({
  label,
  locale,
  value,
  onChange,
  field,
  onSubmit,
  placeholder,
}: {
  label: string
  locale?: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  field: NumberField
  onSubmit?: (event: KeyboardEvent) => void
  placeholder?: string
}) {
  const { unit } = field
  const [refused, setRefused] = useState<{ typed: number; problem: string }>()
  const shown = value === undefined ? refused?.typed : (unit?.shown(value) ?? value)
  const problem = value === undefined ? refused?.problem : undefined
  return (
    <Field className="min-w-0 flex-1" invalid={problem === undefined ? undefined : true}>
      <FieldLabel className={quieterThanLegendClassName}>{label}</FieldLabel>
      <NumberInput
        locale={locale}
        value={shown ?? null}
        min={field.min}
        max={field.max}
        step={field.step}
        snap={field.step !== undefined}
        onValueChange={(next) => {
          if (next === null) {
            setRefused(undefined)
            onChange(undefined)
            return
          }
          const why = unit?.problem?.(next)
          setRefused(why === undefined ? undefined : { typed: next, problem: why })
          onChange(why === undefined ? (unit?.stored(next) ?? next) : undefined)
        }}
      >
        <NumberInputGroup>
          <NumberInputControl
            placeholder={placeholder}
            onKeyDown={(event) => {
              if (event.key === "Enter" && problem === undefined) onSubmit?.(event.nativeEvent)
            }}
          />
        </NumberInputGroup>
      </NumberInput>
      {problem === undefined ? null : <FieldError match>{problem}</FieldError>}
    </Field>
  )
}

export { NumberBox }
