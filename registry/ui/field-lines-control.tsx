"use client"

import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"
import { ResourceLines } from "@/components/ui/resource-lines"

export const layout = ControlLayout.own

export default function LinesControl({ name, field, record, readOnly }: FieldControlProps) {
  return (
    <ResourceLines
      name={name}
      label={field.label}
      description={field.description}
      fields={field.fields ?? []}
      readOnly={readOnly}
      total={field.total}
      layout={field.layout}
      record={record}
    />
  )
}
