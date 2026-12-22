"use client"

import { dataLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"

import { DateTimePicker } from "@/components/ui/date-time-picker"
import type { FieldControlProps } from "@/components/ui/field-parts"
import { dateLabels } from "@/components/ui/resource-kit"

const pad = (part: number) => String(part).padStart(2, "0")

/** An ISO instant (`2026-11-02T13:30:00Z`) as the picker's local `2026-11-02T14:30`. */
export function localOf(value: unknown): string | null {
  if (typeof value !== "string" || value === "") return null
  if (!/[zZ]|[+-]\d{2}:?\d{2}$/u.test(value)) return value.slice(0, 16)
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** The picker's local value back as an ISO instant, what `z.iso.datetime()` takes. */
export function instantOf(local: string | null): string | undefined {
  if (local === null) return undefined
  const date = new Date(local)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export default function DatetimeControl({
  value,
  onChange,
  name,
  required,
  disabled,
  readOnly,
}: FieldControlProps<string>) {
  const labels = useLabels(dataLabelsOf)
  return (
    <DateTimePicker
      value={localOf(value)}
      onValueChange={(next) => {
        onChange(instantOf(next))
      }}
      labels={dateLabels(labels)}
      required={required}
      disabled={disabled || readOnly}
      name={name}
    />
  )
}
