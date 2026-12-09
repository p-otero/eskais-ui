"use client"

import {
  ChangeSide,
  historyWords,
  isWholeRow,
  type AnyResource,
  type HistoryChange,
  type HistoryEntry,
  type Resource,
} from "@eskais/app-sdk"
import { resourceRecordKey, useFormat, useResourceHistory, useResourceLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleIcon, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Dialog, DialogBackdrop, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { RelativeTime } from "@/components/ui/relative-time"
import { resourceHistory, type ResourceHistoryHandle } from "@/components/ui/resource-history-primitive"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useNow } from "@/components/ui/use-now"
import { cn } from "@/lib/utils"

const { Root: HistoryRoot } = createParts(resourceHistory, { root: "div" })

type ResourceHistoryProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  id: Id
  /** The record, for permission rules that read it, and for the timeline's name: "History of Acme". */
  row?: T
  /** Revisions per read. Default 20. */
  size?: number
  className?: string
}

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

/**
 * A record's revisions, newest first, from its resource's `audit.history`: who, what kind and when, each opening to
 * a table of the fields it changed, worded with the resource's labels and values. "Load more" reads older ones. A
 * session `check(ResourceAction.history)` refuses gets the reason instead. Agents get "loadMore" and "show".
 */
function ResourceHistory<T, Id, F>({
  resource: resourceProp,
  id,
  row,
  size,
  className,
}: ResourceHistoryProps<T, Id, F>) {
  const { labels, localeCode: locale, timeZone, resource } = useResourceLayer(resourceProp)
  const text = labels.history
  const fmt = useFormat()
  const now = useNow()
  const client = useQueryClient()
  const history = useResourceHistory(resource, id, { row, ...(size === undefined ? {} : { size }) })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const relationTitle = (target: AnyResource, related: unknown) => {
    for (const [, cached] of client.getQueriesData({ queryKey: resourceRecordKey(target, String(related)) }))
      if (cached !== undefined && cached !== null) return target.title(cached)
    return undefined
  }
  const words = historyWords(resource, { labels, format: fmt, relationTitle })
  const name = row === undefined ? text.title : text.of(resource.title(row))
  const refusal = history.allowed === true ? undefined : history.allowed.reason
  const setOpen = (key: string, open: boolean) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
  }
  const describe = (entry: HistoryEntry<T>) =>
    [words.kind(entry.kind), words.actor(entry), fmt.dateTime(entry.at)].join(" · ")
  const handle: ResourceHistoryHandle = {
    gate: () => refusal ?? (history.isLoading ? labels.loading : undefined),
    refuseMore: () => (history.hasMore ? (history.isLoadingMore ? labels.loading : undefined) : text.noMore),
    loadMore: () => {
      history.loadMore()
    },
    refuseEntry: (key) =>
      history.entries.some((entry) => entry.id === key && entry.changes.length > 0) ? undefined : text.noEntry(key),
    show: (key) => {
      setOpen(key, true)
    },
    entries: () => history.entries.map((entry) => ({ value: entry.id, label: describe(entry) })),
  }

  const body = () => {
    if (refusal !== undefined)
      return (
        <Empty size="inline" data-slot="resource-history-refused">
          <EmptyHeader>
            <EmptyDescription>{refusal}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (history.isLoading) return <LoadingState label={labels.loading} size="inline" />
    if (history.error)
      return (
        <Empty size="inline" data-slot="resource-history-error">
          <EmptyHeader>
            <EmptyTitle>{labels.failed}</EmptyTitle>
            <EmptyDescription>{history.error.message}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (history.entries.length === 0 && !history.hasMore)
      return (
        <Empty size="inline" data-slot="resource-history-empty">
          <EmptyHeader>
            <EmptyDescription>{text.empty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    return (
      <ol data-slot="resource-history-list" className="m-0 flex list-none flex-col gap-items p-0">
        {history.entries.map((entry) => (
          <li
            key={entry.id}
            data-slot="resource-history-entry"
            data-kind={entry.kind}
            className="flex flex-col gap-inline border-b pb-items last:border-b-0"
          >
            <Collapsible
              open={expanded.has(entry.id)}
              disabled={entry.changes.length === 0}
              onOpenChange={(open) => {
                setOpen(entry.id, open)
              }}
            >
              <CollapsibleTrigger className="w-full px-inset-item">
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-inline">
                  <span className="text-body font-medium">{words.kind(entry.kind)}</span>
                  <span className="text-body-sm text-muted-foreground">{words.actor(entry)}</span>
                  <RelativeTime
                    value={entry.at}
                    now={now}
                    locale={locale}
                    {...(timeZone === undefined ? {} : { timeZone })}
                    className="text-caption text-muted-foreground"
                  />
                </span>
                <span className="text-caption text-muted-foreground">
                  {entry.changes.length === 0 ? text.noChanges : text.changes(entry.changes.length, locale)}
                </span>
                {entry.changes.length === 0 ? null : <CollapsibleIcon />}
              </CollapsibleTrigger>
              <CollapsiblePanel>
                <Table aria-label={describe(entry)}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{text.field}</TableHead>
                      <TableHead>{text.before}</TableHead>
                      <TableHead>{text.after}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <ChangeRows changes={entry.changes} words={words} hiddenValue={text.hiddenValue} />
                  </TableBody>
                </Table>
              </CollapsiblePanel>
            </Collapsible>
            {entry.reason === undefined ? null : (
              <p className="px-inset-item text-body-sm text-muted-foreground">{text.reason(entry.reason)}</p>
            )}
          </li>
        ))}
      </ol>
    )
  }

  return (
    <HistoryRoot
      handle={handle}
      aria-label={name}
      aria-busy={history.isLoading || history.isLoadingMore ? "true" : undefined}
      data-slot="resource-history"
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      {body()}
      {refusal === undefined && history.hasMore ? (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          loading={history.isLoadingMore}
          onClick={() => {
            history.loadMore()
          }}
        >
          {text.loadMore}
        </Button>
      ) : null}
    </HistoryRoot>
  )
}

type ResourceHistoryDialogProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** `ResourceHistory` in a dialog titled "History of <title>": the row action's. */
function ResourceHistoryDialog<T, Id, F>({
  resource: resourceProp,
  row,
  open,
  onOpenChange,
}: ResourceHistoryDialogProps<T, Id, F>) {
  const { labels, resource } = useResourceLayer(resourceProp)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent size="lg" data-slot="resource-history-dialog">
        <DialogHeader>
          <DialogTitle>{labels.history.of(resource.title(row))}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {open ? <ResourceHistory resource={resource} id={resource.idOf(row)} row={row} /> : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

export { ResourceHistory, ResourceHistoryDialog }
export type { ResourceHistoryDialogProps, ResourceHistoryProps }
