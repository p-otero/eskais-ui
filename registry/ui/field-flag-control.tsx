"use client"

import { FieldKind } from "@eskais/app-sdk"

import { Checkbox, CheckboxIndicator } from "@/components/ui/checkbox"
import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"
import { Switch } from "@/components/ui/switch"

export const layout = ControlLayout.checked

export default function FlagControl({
  value,
  onChange,
  onBlur,
  name,
  required,
  disabled,
  readOnly,
  field,
}: FieldControlProps<boolean>) {
  const shared = { checked: value ?? false, onBlur, name, required, disabled: disabled || readOnly }
  if (field.kind === FieldKind.switch) return <Switch {...shared} onCheckedChange={onChange} />
  return (
    <Checkbox
      {...shared}
      onCheckedChange={(checked) => {
        onChange(checked === true)
      }}
    >
      <CheckboxIndicator />
    </Checkbox>
  )
}
