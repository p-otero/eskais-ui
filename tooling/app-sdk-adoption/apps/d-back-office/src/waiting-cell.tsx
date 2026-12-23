import { useFormat, useText } from "@eskais/app-sdk/react"

import { Badge } from "@/components/ui/badge"
import type { FieldCellProps } from "@/components/ui/field-parts"

import { overdue } from "./admin/sla"
import { order as schema } from "./admin/schemas"

export function WaitingCell({ value, row }: FieldCellProps<string>) {
  const format = useFormat()
  const t = useText()
  if (value === "") return null
  return (
    <span className="flex items-center gap-inline">
      {format.relative(value)}
      {overdue(schema.parse(row)) && <Badge tone="warning">{t("orders.overdue")}</Badge>}
    </span>
  )
}
