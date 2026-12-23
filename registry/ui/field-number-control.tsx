"use client"

import { NumberBox } from "@/components/ui/field-number-box"
import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"

export const layout = ControlLayout.text

export default function NumberControl(props: FieldControlProps<number>) {
  return <NumberBox {...props} />
}
