"use client"

import { changeRecords, ChangeSide, isWholeRow } from "@eskais/app-sdk/blocks"
import { type ChangeRecords, type historyWords, type HistoryChange } from "@eskais/app-sdk/history"
import { type AnyResource } from "@eskais/app-sdk"

import { resourceRecordKey } from "@eskais/app-sdk/blocks/react"
import type { QueryClient } from "@tanstack/react-query"
import { ArrowRightIcon } from "lucide-react"

import { TableCell, TableRow } from "@/components/ui/table"

/** A record any screen has read already, where a change names only its id. */
function cachedRecord(client: QueryClient, resource: AnyResource, id: string): unknown {
  const found = client.getQueriesData({ queryKey: resourceRecordKey(resource, id) })
  return found.map(([, record]) => record).find((record) => record !== undefined && record !== null)
}

/** The record before and after each entry of a history, newest first, worked back from the record as it is. */
function recordsOfHistory(entries: readonly { changes: readonly HistoryChange[] }[], latest: unknown): ChangeRecords[] {
  let after = latest
  return entries.map(({ changes }) => {
    const records = changeRecords(changes, after)
    after = records.before
    return records
  })
}

function ChangeRows({
  changes,
  words,
  hiddenValue,
  records,
}: {
  changes: readonly HistoryChange[]
  words: ReturnType<typeof historyWords>
  hiddenValue: string
  /** The record on each side, for an amount whose currency is read from it. */
  records?: ChangeRecords | undefined
}) {
  return changes.map((change) => {
    const key = `${change.path}#${(change.rows ?? []).join("/")}`
    if (isWholeRow(change))
      return (
        <TableRow key={key} data-slot="resource-history-change">
          <TableCell colSpan={3} wrap>
            {words.change(change, records)}
          </TableCell>
        </TableRow>
      )
    return (
      <TableRow key={key} data-slot="resource-history-change" data-hidden={change.hidden ? "" : undefined}>
        <TableCell className="font-medium" wrap>
          {words.field(change)}
        </TableCell>
        <TableCell className="text-muted-foreground" wrap>
          {change.hidden ? hiddenValue : words.value(change, ChangeSide.before, records)}
        </TableCell>
        <TableCell wrap>{change.hidden ? hiddenValue : words.value(change, ChangeSide.after, records)}</TableCell>
      </TableRow>
    )
  })
}

/** Each change on its own line: the field, its value before struck through, and the one after. */
function ChangeList({
  changes,
  words,
  hiddenValue,
  records,
}: {
  changes: readonly HistoryChange[]
  words: ReturnType<typeof historyWords>
  hiddenValue: string
  /** The record on each side, for an amount whose currency is read from it. */
  records?: ChangeRecords | undefined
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
            words.change(change, records)
          ) : (
            <>
              <span className="text-muted-foreground">{words.field(change)}</span>
              {change.hidden ? (
                <span>{hiddenValue}</span>
              ) : (
                <>
                  <del className="text-muted-foreground">{words.value(change, ChangeSide.before, records)}</del>
                  <ArrowRightIcon className="size-3.5 self-center text-muted-foreground rtl:-scale-x-100" />
                  <ins className="font-medium no-underline">{words.value(change, ChangeSide.after, records)}</ins>
                </>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

export { cachedRecord, ChangeList, ChangeRows, recordsOfHistory }
