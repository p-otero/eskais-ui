"use client"

import {
  actorsName,
  ApprovalStatus,
  refusalReason,
  type AnyResource,
  type Approval,
  type ApprovalSource,
} from "@eskais/app-sdk"
import { useApprovalDecision, useApprovals, useDataLayer, type UseApprovalsOptions } from "@eskais/app-sdk/react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty"
import { LoadingState } from "@/components/ui/loading-state"
import { RelativeTime } from "@/components/ui/relative-time"
import { ActionPreviewView } from "@/components/ui/resource-action-preview"
import { StatusPill } from "@/components/ui/status-pill"
import { toast } from "@/components/ui/toast"
import type { Tone } from "@/lib/tone"
import { cn } from "@/lib/utils"

type ResourceApprovalsProps = {
  /** The `DataLayer`'s `approvals` by default: `defineApprovals(…)` in the page, or `restApprovals(…)`. */
  source?: ApprovalSource
  /** `pending` by default; pass more to show decided ones with their status. */
  status?: UseApprovalsOptions["status"]
  /** Word a preview's fields with these resources' labels when the source can't name the action. */
  resources?: readonly AnyResource[]
  className?: string
}

const noResources: readonly AnyResource[] = []

const toneOf = {
  [ApprovalStatus.pending]: "warning",
  [ApprovalStatus.approved]: "success",
  [ApprovalStatus.rejected]: "destructive",
  [ApprovalStatus.expired]: "neutral",
} as const satisfies Record<ApprovalStatus, Tone>

/**
 * The calls waiting for a person: each with who asked (an agent for a person), why it needs approval, what it would
 * change and when it expires, and Approve and Reject. Approving runs the call once; an agent can press Approve only
 * with its person's say-so (`data-agent-confirm`). A person who can't decide sees why on the disabled buttons.
 */
function ResourceApprovals({ source, status, resources = noResources, className }: ResourceApprovalsProps) {
  const { labels, errors, locale, approvals: layerSource } = useDataLayer()
  const given = source ?? layerSource
  const text = labels.governance
  const list = useApprovals(given, status === undefined ? {} : { status })
  const decision = useApprovalDecision(given)

  const resourceOf = (approval: Approval) =>
    given?.actionOf?.(approval)?.options.resource ?? resources.find((entry) => entry.key === approval.resource)

  const decide = (approval: Approval, approve: boolean) => {
    const running = approve ? decision.approve(approval) : decision.reject(approval)
    running.catch((error: unknown) => {
      const failure = errors.classify(error)
      toast.error(labels.failed, { description: errors.text(failure, locale, labels.errors) })
    })
    return running
  }

  const body = () => {
    if (list.isLoading) return <LoadingState label={labels.loading} variant="skeleton" />
    if (list.error)
      return (
        <p className="text-body-sm text-destructive">
          {errors.text(errors.classify(list.error), locale, labels.errors)}
        </p>
      )
    if (list.approvals.length === 0)
      return (
        <Empty size="panel">
          <EmptyHeader>
            <EmptyDescription>{text.approvalsEmpty}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )
    return (
      <ul className="flex flex-col gap-items">
        {list.approvals.map((approval) => {
          const allowed = decision.check(approval)
          const why = refusalReason(allowed)
          const open = approval.status === ApprovalStatus.pending
          const busy = decision.decidingId === approval.id
          const titleId = `approval-${approval.id}`
          const sentence = approval.preview?.summary ?? approval.label
          const records = approval.preview?.records ?? []
          const name =
            records.length === 1 ? [approval.label, records[0]?.title].filter(Boolean).join(" ") : approval.label
          return (
            <li
              key={approval.id}
              aria-labelledby={titleId}
              data-slot="approval-item"
              data-status={approval.status}
              className="flex flex-col gap-items rounded-surface border bg-card p-inset-surface"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-inline">
                <h3 id={titleId} className="text-title-sm">
                  {sentence}
                </h3>
                {open ? null : <StatusPill tone={toneOf[approval.status]}>{text.status(approval.status)}</StatusPill>}
              </div>
              <p className="flex flex-wrap items-baseline gap-x-items gap-y-inline text-body-sm text-muted-foreground">
                <span>{text.requestedBy(actorsName(approval.requestedBy, locale))}</span>
                {open ? (
                  <span>
                    {text.expires} <RelativeTime value={approval.expiresAt} />
                  </span>
                ) : null}
              </p>
              {approval.preview ? (
                <ActionPreviewView preview={approval.preview} resource={resourceOf(approval)} hideSummary />
              ) : null}
              {approval.reason === undefined ? null : (
                <p className="text-body-sm text-muted-foreground">{text.approvalReason(approval.reason)}</p>
              )}
              {approval.outcome?.ok === false ? (
                <p data-slot="approval-failure" className="text-body-sm text-destructive">
                  {labels.failed}: {approval.outcome.message}
                </p>
              ) : null}
              {approval.note === undefined ? null : <p className="text-body-sm italic">{approval.note}</p>}
              {open ? (
                <div className="flex flex-wrap gap-items">
                  <Button
                    size="sm"
                    aria-label={text.approveItem(name)}
                    data-agent-confirm={text.approveItem(sentence)}
                    disabled={why !== undefined}
                    focusableWhenDisabled={why !== undefined}
                    tooltip={why}
                    loading={busy}
                    onClick={() => decide(approval, true)}
                  >
                    {text.approve}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={text.rejectItem(name)}
                    disabled={why !== undefined || busy}
                    focusableWhenDisabled={why !== undefined}
                    tooltip={why}
                    onClick={() => decide(approval, false)}
                  >
                    {text.reject}
                  </Button>
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section
      aria-label={text.approvals}
      aria-busy={list.isLoading ? "true" : undefined}
      data-slot="resource-approvals"
      className={cn("flex min-w-0 flex-col gap-items", className)}
    >
      {body()}
    </section>
  )
}

export { ResourceApprovals }
export type { ResourceApprovalsProps }
