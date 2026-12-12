"use client"

import { ChangeSide, isWholeRow, type historyWords, type HistoryChange } from "@eskais/app-sdk"

import { TableCell, TableRow } from "@/components/ui/table"

function ChangeRows({
  changes,
  words,
  hiddenValue,
}: {
  changes: readonly HistoryChange[]
  words: ReturnType<typeof historyWords>
  hiddenValue: string
}) {
  return changes.map((change) => {
    const key = `${change.path}#${(change.rows ?? []).join("/")}`
    if (isWholeRow(change))
      return (
        <TableRow key={key} data-slot="resource-history-change">
          <TableCell colSpan={3} wrap>
            {words.change(change)}
          </TableCell>
        </TableRow>
      )
    return (
      <TableRow key={key} data-slot="resource-history-change" data-hidden={change.hidden ? "" : undefined}>
        <TableCell className="font-medium" wrap>
          {words.field(change)}
        </TableCell>
        <TableCell className="text-muted-foreground" wrap>
          {change.hidden ? hiddenValue : words.value(change, ChangeSide.before)}
        </TableCell>
        <TableCell wrap>{change.hidden ? hiddenValue : words.value(change, ChangeSide.after)}</TableCell>
      </TableRow>
    )
  })
}

export { ChangeRows }
