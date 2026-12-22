"use client"

import { DescriptionDetails, DescriptionItem, DescriptionList, DescriptionTerm } from "@/components/ui/description-list"
import type { FieldCellProps } from "@/components/ui/field-parts"
import { renderCell } from "@/components/ui/resource-cell"
import { isRecord } from "@/lib/narrow"

/** A record inside the record, each value drawn by its own field's cell. */
function GroupCell({ value, row, column, options }: FieldCellProps) {
  if (!isRecord(value)) return null
  return (
    <DescriptionList layout="grid" labels={{ empty: options.labels.notSet }}>
      {(column.columns ?? [])
        .filter((each) => !each.hidden)
        .map((each) => (
          <DescriptionItem key={each.key}>
            <DescriptionTerm>{each.label}</DescriptionTerm>
            <DescriptionDetails>{renderCell(each, value, { ...options, parent: row })}</DescriptionDetails>
          </DescriptionItem>
        ))}
    </DescriptionList>
  )
}

export { GroupCell }
