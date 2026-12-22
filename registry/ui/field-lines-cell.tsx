"use client"

import type { FieldCellProps } from "@/components/ui/field-parts"
import { renderCell } from "@/components/ui/resource-cell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { isRecord } from "@/lib/narrow"

/** A record's lines, each value drawn by its own field's cell. */
function LinesCell({ value, row, column, options }: FieldCellProps) {
  const lines: readonly unknown[] = Array.isArray(value) ? value : []
  const columns = (column.columns ?? []).filter((each) => !each.hidden)
  return (
    <Table aria-label={column.label}>
      <TableHeader>
        <TableRow>
          {columns.map((each) => (
            <TableHead key={each.key} data-align={each.align} className="data-[align=end]:text-end">
              {each.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.filter(isRecord).map((line, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- a record's lines have no id; each is its place
          <TableRow key={index}>
            {columns.map((each) => (
              <TableCell key={each.key} data-align={each.align} className="data-[align=end]:text-end">
                {renderCell(each, line, { ...options, parent: row })}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export { LinesCell }
