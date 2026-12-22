"use client"

import { TimeInput } from "@/components/ui/date-time-picker"
import type { FieldControlProps } from "@/components/ui/field-parts"

export default function TimeControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
}: FieldControlProps<string>) {
  return (
    <TimeInput
      value={value ?? null}
      onValueChange={onChange}
      onBlur={onBlur}
      name={name}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
    />
  )
}
