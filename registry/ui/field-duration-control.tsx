"use client"

import { dataLabelsOf, JsonType } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"

import { DurationInput } from "@/components/ui/duration-input"
import { durationText } from "@/components/ui/field-duration-text"
import type { FieldControlProps } from "@/components/ui/field-parts"

function secondsOf(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  const text = durationText(value)
  if (text === undefined) return null
  return text.split(":").reduce((total, part) => total * 60 + Number(part), 0)
}

/** Seconds as an ISO 8601 duration, `PT1H30M`. */
export function isoDurationOf(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const parts = `${hours > 0 ? `${String(hours)}H` : ""}${minutes > 0 ? `${String(minutes)}M` : ""}${rest > 0 || seconds === 0 ? `${String(rest)}S` : ""}`
  return `PT${parts}`
}

export default function DurationControl({
  value,
  onChange,
  onBlur,
  required,
  disabled,
  readOnly,
  field,
}: FieldControlProps<string | number>) {
  const labels = useLabels(dataLabelsOf)
  const countsSeconds = field.valueType === JsonType.number || field.valueType === JsonType.integer
  const asText = typeof value === "string" || (typeof value !== "number" && !countsSeconds)
  return (
    <DurationInput
      value={secondsOf(value)}
      onValueChange={(seconds) => {
        onChange(seconds === null ? undefined : asText ? isoDurationOf(seconds) : seconds)
      }}
      onBlur={onBlur}
      required={required}
      disabled={disabled || readOnly}
      text={{ invalid: labels.invalidDuration }}
    />
  )
}
