"use client"

import { FieldSet } from "@/components/ui/field"
import { ControlLayout, type FieldControlProps } from "@/components/ui/field-parts"
import { ResourceField } from "@/components/ui/resource-fields"

export const layout = ControlLayout.own

/** The fields of a record inside the record, under their label. */
export default function GroupControl({ name, field, record, readOnly }: FieldControlProps) {
  return (
    <FieldSet legend={field.label} description={field.description} className="col-span-full grid gap-group">
      {(field.fields ?? []).map((child) => (
        <ResourceField
          key={child.key}
          field={{
            ...child,
            key: `${name}.${child.key}`,
            ...(child.altField === undefined ? {} : { altField: `${name}.${child.altField}` }),
          }}
          context={{ row: undefined, record, disabled: readOnly, path: name }}
        />
      ))}
    </FieldSet>
  )
}
