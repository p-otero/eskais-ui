"use client"

import { ChangeSide, isWholeRow, type historyWords, type HistoryChange } from "@eskais/app-sdk"

import { ArrowRightIcon } from "lucide-react"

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

/** Each change on its own line: the field, its value before struck through, and the one after. */
function ChangeList({
  changes,
  words,
  hiddenValue,
}: {
  changes: readonly HistoryChange[]
  words: ReturnType<typeof historyWords>
  hiddenValue: string
}) {
  return (
    <ul data-slot="change-list" className="flex flex-col gap-inline text-body-sm">
      {changes.map((change) => (
        <li
          key={`${change.path}#${(change.rows ?? []).join("/")}`}
          data-slot="resource-history-change"
          data-hidden={change.hidden ? "" : undefined}
          className="flex min-w-0 flex-wrap items-baseline gap-inline break-words"
        >
          {isWholeRow(change) ? (
            words.change(change)
          ) : (
            <>
              <span className="text-muted-foreground">{words.field(change)}</span>
              {change.hidden ? (
                <span>{hiddenValue}</span>
              ) : (
                <>
                  <del className="text-muted-foreground">{words.value(change, ChangeSide.before)}</del>
                  <ArrowRightIcon className="size-3.5 self-center text-muted-foreground rtl:-scale-x-100" />
                  <ins className="font-medium no-underline">{words.value(change, ChangeSide.after)}</ins>
                </>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

export { ChangeList, ChangeRows }
