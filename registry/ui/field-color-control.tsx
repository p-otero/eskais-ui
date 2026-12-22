"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"

import { ColorPicker } from "@/components/ui/color-picker"
import type { FieldControlProps } from "@/components/ui/field-parts"

export default function ColorControl({ value, onChange, disabled, readOnly }: FieldControlProps<string>) {
  const labels = useLabels(dataLabelsOf)
  return (
    <ColorPicker
      value={value === null || value === "" ? undefined : value}
      onValueChange={onChange}
      disabled={disabled || readOnly}
      labels={{ value: labels.controls.colorValue }}
    />
  )
}
