"use client"

import { seriesLabelsOf } from "@eskais/app-sdk"
import { RecurrenceFrequency } from "@eskais/app-sdk/features"
import { useLabels } from "@eskais/app-sdk/react"

import type { FieldCellProps } from "@/components/ui/field-parts"
import { isRecord } from "@/lib/narrow"

/** How often a record repeats, in the form's words: "Every week". */
function RecurrenceCell({ value, text }: FieldCellProps) {
  const labels = useLabels(seriesLabelsOf)
  const frequency = isRecord(value) ? value.frequency : undefined
  if (frequency === RecurrenceFrequency.daily) return labels.daily
  return frequency === RecurrenceFrequency.weekly ? labels.weekly : text
}

export { RecurrenceCell }
