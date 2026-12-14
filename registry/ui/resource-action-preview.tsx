"use client"

import {
  changeRecords,
  historyPaths,
  historyWords,
  RevisionKind,
  type ActionPreview,
  type ActionTarget,
  type AnyAction,
  type AnyResource,
  type Session,
} from "@eskais/app-sdk"
import { useActionPreview, useDataLayer, useFormat } from "@eskais/app-sdk/react"

import { useQueryClient } from "@tanstack/react-query"

import { cachedRecord, ChangeList } from "@/components/ui/resource-change-rows"
import { LoadingState } from "@/components/ui/loading-state"
import { cn } from "@/lib/utils"

type ActionPreviewViewProps = {
  preview: ActionPreview
  /** Words the changed fields with its labels and values; without it, the records show their titles only. */
  resource?: AnyResource | undefined
  /** Leaves the summary out, for a surface whose heading already says it. */
  hideSummary?: boolean
  className?: string
}

/** What an action would change: its summary and, per record, the fields it changes from what to what. */
function ActionPreviewView({ preview, resource, hideSummary = false, className }: ActionPreviewViewProps) {
  const { labels, session } = useDataLayer()
  const fmt = useFormat()
  const client = useQueryClient()
  const text = labels.history
  const words = resource ? historyWords(resource, { labels, format: fmt }) : undefined
  const hidden = resource ? historyPaths(resource, { session }).hidden : new Set<string>()
  const records = preview.records ?? []
  const named = (record: (typeof records)[number]) =>
    records.length === 1 &&
    (record.kind ?? RevisionKind.updated) === RevisionKind.updated &&
    record.title !== undefined &&
    preview.summary?.includes(record.title) === true
  return (
    <section
      aria-label={labels.governance.preview}
      data-slot="action-preview"
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      {preview.summary === undefined || hideSummary ? null : <p className="text-body">{preview.summary}</p>}
      {records.length === 0 ? null : (
        <ul className="flex flex-col gap-items">
          {records.map((record) => {
            const changes = (record.changes ?? []).map((change) => ({ ...change, hidden: hidden.has(change.path) }))
            const saved = record.record ?? (resource ? cachedRecord(client, resource, record.id) : undefined)
            return (
              <li
                key={`${record.resource ?? ""}:${record.id}`}
                data-slot="action-preview-record"
                className="flex flex-col gap-inline"
              >
                {named(record) ? null : (
                  <p className="flex flex-wrap items-baseline gap-inline text-body-sm">
                    <span className="font-medium">{record.title ?? record.id}</span>
                    {record.kind === undefined || record.kind === RevisionKind.updated || !words ? null : (
                      <span className="text-muted-foreground">{words.kind(record.kind)}</span>
                    )}
                  </p>
                )}
                {changes.length === 0 || !words ? null : (
                  <ChangeList
                    changes={changes}
                    words={words}
                    hiddenValue={text.hiddenValue}
                    records={changeRecords(changes, saved)}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

type ActionPreviewPanelProps = {
  action: AnyAction
  target: ActionTarget<unknown>
  input?: unknown
  /** Reads it only while true, as a confirm step that's open. */
  enabled?: boolean
  session?: Session | undefined
  className?: string
}

/** The action's `preview` for the target, read when it's shown: a placeholder while it loads, a line when it fails. */
function ActionPreviewPanel({ action, target, input, enabled = true, session, className }: ActionPreviewPanelProps) {
  const { labels } = useDataLayer()
  const state = useActionPreview(action, target, input, { enabled, session })
  if (!action.previews) return null
  if (state.preview)
    return <ActionPreviewView preview={state.preview} resource={action.options.resource} className={className} />
  if (state.error)
    return (
      <p data-slot="action-preview" data-state="error" className={cn("text-body-sm text-muted-foreground", className)}>
        {labels.governance.previewFailed}
      </p>
    )
  return (
    <LoadingState
      label={labels.governance.preview}
      variant="skeleton"
      rows={2}
      size="inline"
      data-slot="action-preview"
      data-state="loading"
      className={className}
    />
  )
}

export { ActionPreviewPanel, ActionPreviewView }
export type { ActionPreviewPanelProps, ActionPreviewViewProps }
