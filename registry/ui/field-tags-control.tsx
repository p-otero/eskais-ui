"use client"

import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"
import { TokenInput, TokenInputEditor } from "@/components/ui/token-input"

export const layout = ControlLayout.text
export const wide = true

export default function TagsControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
}: FieldControlProps<readonly string[]>) {
  return (
    <TokenInput
      tokenType="label"
      value={value ?? []}
      onValueChange={onChange}
      onBlur={onBlur}
      name={name}
      required={required}
      disabled={disabled}
      readOnly={readOnly}
    >
      <TokenInputEditor placeholder={field.placeholder} />
    </TokenInput>
  )
}
