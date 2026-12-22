import { choiceField, ColumnKind, withUi } from "@eskais/app-sdk"
import { valueAt } from "@eskais/app-sdk/blocks"

import { Badge } from "@/components/ui/badge"
import { CellBadges } from "@/components/ui/field-badges"
import { dateOf, textOf } from "@/components/ui/field-format"
import { InStateFor } from "@/components/ui/field-in-state"
import { lazyControl, type FieldCellProps } from "@/components/ui/field-parts"
import { StatusPill } from "@/components/ui/status-pill"
import { isOneOf, stringOf } from "@/lib/narrow"
import { Tone, tones } from "@/lib/tone"

function ChoiceCell({ value, text, row, column, options }: FieldCellProps) {
  const labelOf = (item: unknown) =>
    column.options?.find((option) => option.value === stringOf(item))?.label ?? textOf(item, options.locale)
  if (Array.isArray(value)) return <CellBadges items={value.map(labelOf)} />
  const stated =
    column.since === undefined ? text : <InStateFor state={text} at={dateOf(valueAt(row, column.since))} {...options} />
  const named = column.tones?.[stringOf(value)]
  const tone = isOneOf(tones, named) ? named : Tone.neutral
  if (column.kind === ColumnKind.status) return <StatusPill tone={tone}>{stated}</StatusPill>
  if (column.kind === ColumnKind.badge) return <Badge tone={column.tones ? tone : undefined}>{stated}</Badge>
  return stated
}

/** One of a `defineValues`, or several: its labels, tones and order serve the cell, the control and the filter. */
export const choice = /* @__PURE__ */ withUi(choiceField, {
  cell: ChoiceCell,
  control: /* @__PURE__ */ lazyControl(() => import("@/components/ui/field-choice-control")),
})
