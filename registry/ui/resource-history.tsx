"use client"

import { DecisionKind, type AnyResource, type Resource } from "@eskais/app-sdk"
import { historyWords, type HistoryEntry } from "@eskais/app-sdk/history"
import { isActionEntry } from "@eskais/app-sdk/blocks"
import { historyLabelsOf } from "@eskais/app-sdk"
import { useFormat, useLabels, useResourceLayer } from "@eskais/app-sdk/react"
import { useResourceHistory } from "@eskais/app-sdk/history/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleIcon, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Dialog, DialogBackdrop, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { RelativeTime } from "@/components/ui/relative-time"
import { cachedRecord, ChangeRows } from "@/components/ui/resource-change-rows"
import { resourceHistory, type ResourceHistoryHandle } from "@/components/ui/resource-history-primitive"
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useResourceHistoryRecords } from "@/components/ui/use-resource-history-records"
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

/**
 * A record's history, newest first, from its resource's `audit.history`: who changed it, or what was done to it and
 * what they wrote, and when. An entry that changed fields opens to a table of them, worded with the resource's labels
 * and values. "Load more" reads older ones. A session `check(ResourceAction.history)` refuses gets the reason instead.
 * Agents get "loadMore" and "show".
 */
function ResourceHistory<T, Id, F>({
  resource: resourceProp,
  id,
  row,
  size,
  className,
}: ResourceHistoryProps<T, Id, F>) {
  const { labels, localeCode: locale, timeZone, session, resource } = useResourceLayer(resourceProp)
  const text = useLabels(historyLabelsOf, resourceProp)
  const fmt = useFormat()
  const now = useNow()
  const client = useQueryClient()
  const history = useResourceHistory(resource, id, { row, ...(size === undefined ? {} : { size }) })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const relationTitle = (target: AnyResource, related: unknown) => {
    const cached = cachedRecord(client, target, String(related))
    return cached === undefined ? undefined : target.title(cached)
  }
  const words = historyWords(resource, { labels: text, format: fmt, session, relationTitle })
  const { records, isLoading: isReading } = useResourceHistoryRecords(
    resource,
    history.entries,
    row ?? cachedRecord(client, resource, resource.idKey(id)),
  )
  const name = row === undefined ? text.title : text.of(resource.title(row))
  const refusal = history.decision.kind === DecisionKind.allowed ? undefined : history.decision.reason
  const setOpen = (key: string, open: boolean) => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
  }
  const describe = (entry: HistoryEntry<T>) => [words.summary(entry), fmt.dateTime(entry.at)].join(" · ")
  const handle: ResourceHistoryHandle = {
    refusal: labels.refusal,
    gate: () => refusal ?? (history.isLoading ? labels.loading : undefined),
    refuseMore: () => (history.hasMore ? (history.isLoadingMore ? labels.loading : undefined) : text.noMore),
    loadMore: () => {
      history.loadMore()
    },
    refuseEntry: (key) => {
      const entry = history.entries.find((candidate) => candidate.id === key)
      if (entry === undefined) return text.noEntry(key)
      return entry.changes.length === 0 ? text.noChanges : undefined
    },
    show: (key) => {
      setOpen(key, true)
    },
    entries: () => history.entries.map((entry) => ({ value: entry.id, label: describe(entry) })),
  }

  const headline = (entry: HistoryEntry<T>) => (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-inline">
      <span className="line-clamp-2 text-body">{words.entry(entry)}</span>
      {entry.step === undefined ? null : (
        <span data-slot="resource-history-step" className="text-caption text-muted-foreground">
          {words.step(entry.step)}
        </span>
      )}
      <RelativeTime
        value={entry.at}
        now={now}
        locale={locale}
        {...(timeZone === undefined ? {} : { timeZone })}
        className="text-caption text-muted-foreground"
      />
    </span>
  )

  const written = (entry: HistoryEntry<T>) =>
    entry.reason === undefined ? null : (
      <p data-slot="resource-history-reason" className="px-inset-item text-body-sm text-muted-foreground">
        {isActionEntry(entry) ? entry.reason : text.reason(entry.reason)}
      </p>
    )

  const body = () => {
    if (refusal !== undefined)
      return (
        <Empty size="inline" data-slot="resource-history-refused">
          <EmptyHeader>
            <EmptyDescription>{refusal}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    if (history.isLoading || isReading) return <LoadingState label={labels.loading} size="inline" />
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
        {history.entries.map((entry, index) => (
          <li
            key={entry.id}
            data-slot="resource-history-entry"
            data-kind={entry.kind}
            className="flex flex-col gap-inline border-b pb-items last:border-b-0"
          >
            {isActionEntry(entry) && entry.changes.length === 0 ? (
              <>
                <div className="flex min-h-control items-center px-inset-item font-medium">{headline(entry)}</div>
                {written(entry)}
              </>
            ) : (
              <Collapsible
                className="gap-inline"
                open={expanded.has(entry.id)}
                disabled={entry.changes.length === 0}
                onOpenChange={(open) => {
                  setOpen(entry.id, open)
                }}
              >
                <CollapsibleTrigger className="w-full px-inset-item">
                  {headline(entry)}
                  {entry.changes.length === 0 ? (
                    <span className="text-caption text-muted-foreground">{text.noChanges}</span>
                  ) : (
                    <CollapsibleIcon />
                  )}
                </CollapsibleTrigger>
                {written(entry)}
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
                      <ChangeRows
                        changes={entry.changes}
                        words={words}
                        hiddenValue={text.hiddenValue}
                        records={records[index]}
                      />
                    </TableBody>
                  </Table>
                </CollapsiblePanel>
              </Collapsible>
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
  const { resource } = useResourceLayer(resourceProp)
  const text = useLabels(historyLabelsOf, resourceProp)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>{text.of(resource.title(row))}</DialogTitle>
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
