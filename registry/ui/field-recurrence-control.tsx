"use client"

import type { Recurrence } from "@eskais/app-sdk/features"
import type { ReactNode } from "react"

import type { FieldControlProps } from "@/components/ui/field-parts"
import { useFormWatch } from "@/components/ui/form"
import { RecurrenceField } from "@/components/ui/resource-recurrence"

export const wide = true

function WatchedStart({ name, render }: { name: string; render: (start: unknown) => ReactNode }) {
  return render(useFormWatch(name))
}

/** How often a record repeats, its dates counted from the field its `series.start` names. */
export default function RecurrenceControl({
  value,
  onChange,
  disabled,
  readOnly,
  field,
}: FieldControlProps<Recurrence>) {
  const control = (start: unknown) => (
    <RecurrenceField value={value} onValueChange={onChange} start={start} disabled={disabled || readOnly} />
  )
  const start = field.series?.start
  return start === undefined ? control(undefined) : <WatchedStart name={start} render={control} />
}
