"use client"

import { Field, FieldLabel } from "@/components/ui/field"
import type { FilterControlProps } from "@/components/ui/filter-field"
import { ServerCombobox } from "@/components/ui/server-combobox"
import { FilterFieldKind } from "@/lib/filter-schema"
import { isStringArray } from "@/lib/narrow"

function RemoteControl({
  field,
  value,
  onValueChange,
  onValueLabels,
  valueLabels,
  labels,
  className,
  locale,
}: FilterControlProps) {
  if (field.kind !== FilterFieldKind.remoteOption) return null
  const getValue = field.getValue ? (option: unknown) => field.getValue?.(option) ?? "" : undefined
  return (
    <Field className={className}>
      <FieldLabel>{field.label}</FieldLabel>
      {field.multiple ? (
        <ServerCombobox
          locale={locale}
          multiple
          source={field.source}
          getLabel={(option) => field.getLabel(option)}
          getValue={getValue}
          valueLabels={valueLabels}
          placeholder={Array.isArray(value) && value.length > 0 ? undefined : labels.any}
          value={isStringArray(value) ? value : []}
          onValueChange={(next, change) => {
            onValueLabels?.(change.labels)
            onValueChange(next.length === 0 ? undefined : next)
          }}
        />
      ) : (
        <ServerCombobox
          locale={locale}
          source={field.source}
          getLabel={(option) => field.getLabel(option)}
          getValue={getValue}
          valueLabels={valueLabels}
          placeholder={field.allLabel ?? labels.any}
          value={typeof value === "string" ? value : null}
          onValueChange={(next, change) => {
            onValueLabels?.(change.labels)
            onValueChange(next ?? undefined)
          }}
        />
      )}
    </Field>
  )
}

export default RemoteControl
