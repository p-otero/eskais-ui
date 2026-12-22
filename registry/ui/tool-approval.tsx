"use client"

import { Tone } from "@/lib/tone"
import { usePart, usePrimitive } from "@ui-sdk/react/primitive"
import { useId, useState, type KeyboardEvent, type ReactNode } from "react"
import { CheckIcon, ClockAlertIcon, RefreshCwIcon, RotateCcwIcon, TriangleAlertIcon, XIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ExpiryCountdown, type ExpiresInText } from "@/components/ui/expiry-countdown"
import { Link } from "@/components/ui/link"
import { AgentDecision, ExactArguments, SummaryRows, type ToolApprovalRow } from "@/components/ui/tool-approval-parts"
import {
  toolApproval,
  ToolApprovalDecision,
  ToolApprovalState,
  type ToolApprovalStore,
  type ToolApprovalTarget,
} from "@/components/ui/tool-approval-primitive"
import { useExpiry } from "@/components/ui/use-expiry"
import { useToolApprovalGuard } from "@/components/ui/use-tool-approval-guard"
import { VisibleText } from "@/components/ui/visible-text"
import { rejectionContent, type RejectionFallback } from "@/lib/rejection-content"

import { cn } from "@/lib/utils"

type ToolApprovalRequest = {
  id: string
  /** The server's digest of the request. A new one on screen turns Approve off until the person reviews it again. */
  revision: string
  tool: { name: string; title: string }
  risk: { tone: Tone; label: string; description?: string }
  /** The exact text that is signed, shown byte for byte: never parsed and printed again. */
  argumentsJson: string
  /** An aid read before the exact arguments, under `text.summary`. */
  rows?: readonly ToolApprovalRow[]
  /** The request this one retries, with a way to it. */
  retryOf?:
    | { label: string; onSelect?: () => void; href?: undefined }
    | { label: string; href: string; onSelect?: undefined }
}

type ToolApprovalBaseText = {
  approve: string
  reject: string
  /** Heads the exact arguments, like "Exact arguments, as signed". */
  arguments: string
  /** Heads the rows and says they are only a summary, like "Summary (the exact arguments below are what is signed)". */
  summary: string
  /** Shown and announced when the request changes on screen, like "This request changed. Review it again." */
  changed: string
  /** The button that acknowledges the changed request. */
  reviewAgain: string
  approved: string
  rejected: string
  expired: string
  superseded: string
  /** Shown when deciding fails with something other than a string or a node. */
  error: RejectionFallback
  /** The time left, while it can still be decided. */
  expiresIn?: ExpiresInText
}

/** What an agent may do with the request: only read it, or decide it with its person confirming. */
export const ToolAgentApproval = { deny: "deny", confirm: "confirm" } as const
export type ToolAgentApproval = (typeof ToolAgentApproval)[keyof typeof ToolAgentApproval]

type ToolApprovalAgentProps =
  | {
      /** `"deny"` (default): agents read the request and can't decide it. */
      agentApproval?: typeof ToolAgentApproval.deny
      text: ToolApprovalBaseText
    }
  | {
      /** `"confirm"`: an agent can approve or reject, and its person confirms each decision first. */
      agentApproval: typeof ToolAgentApproval.confirm
      text: ToolApprovalBaseText & { approveAgentConfirm: string; rejectAgentConfirm: string }
    }

type ToolApprovalLabels = {
  copy: string
  copied: string
}

const toolApprovalLabels: ToolApprovalLabels = { copy: "Copy", copied: "Copied" }

type ToolApprovalProps = ToolApprovalAgentProps & {
  request: ToolApprovalRequest
  state: ToolApprovalState
  /** When it can no longer be decided; deciding stops then. */
  expiresAt?: Date | number
  onApprove: (target: ToolApprovalTarget) => unknown
  onReject: (target: ToolApprovalTarget) => unknown
  labels?: Partial<ToolApprovalLabels>
  /** The tool's title is a heading of this level; the summary and the arguments are one below. */
  headingLevel?: 2 | 3 | 4
  className?: string
}

const headings = { 2: "h2", 3: "h3", 4: "h4" } as const
const ignoreRefusal = () => undefined
const ignoreHeldKey = (event: KeyboardEvent) => {
  if (event.repeat) event.preventDefault()
}
const rootAttributes: Record<`data-${string}`, string> = { "data-slot": "tool-approval" }

function requestKey(request: ToolApprovalRequest) {
  const { id, revision, tool, risk, argumentsJson, rows, retryOf } = request
  return JSON.stringify([id, revision, tool.name, tool.title, risk, argumentsJson, rows ?? [], retryOf?.label ?? null])
}

function focusRootWhenActionsLeave(node: HTMLElement | null) {
  if (!node) return undefined
  const root = node.closest<HTMLElement>('[data-slot="tool-approval"]')
  return () => {
    if (node.contains(node.ownerDocument.activeElement)) root?.focus({ preventScroll: true })
  }
}

function outcomeText(state: ToolApprovalStore, text: ToolApprovalBaseText): string | null {
  if (state.state !== ToolApprovalState.pending) return text[state.state]
  return state.expired ? text.expired : null
}

const outcomeLook = {
  approved: { tone: "success", icon: <CheckIcon /> },
  rejected: { tone: "neutral", icon: <XIcon /> },
  expired: { tone: "warning", icon: <ClockAlertIcon /> },
  superseded: { tone: "neutral", icon: <RefreshCwIcon /> },
} satisfies Record<Exclude<ToolApprovalState, typeof ToolApprovalState.pending>, { tone: Tone; icon: ReactNode }>

function RetryOf({ retryOf }: { retryOf: NonNullable<ToolApprovalRequest["retryOf"]> }) {
  const content = (
    <>
      <RotateCcwIcon className="size-3.5 shrink-0" />
      <VisibleText text={retryOf.label} />
    </>
  )
  if (retryOf.href !== undefined) {
    return (
      <Link href={retryOf.href} variant="standalone" className="w-fit text-body-sm">
        {content}
      </Link>
    )
  }
  if (!retryOf.onSelect) {
    return <p className="flex items-center gap-inline text-body-sm text-muted-foreground">{content}</p>
  }
  return (
    <Button variant="link" size="sm" className="w-fit px-0" onClick={retryOf.onSelect}>
      {content}
    </Button>
  )
}

/**
 * One tool call for a person to approve or reject. The exact arguments show whole, every hidden character drawn. A
 * request that changes on screen needs a second review before Approve, and presses within half a second of it
 * appearing, moving or being uncovered are ignored. Agents read it; with `agentApproval="confirm"`, they decide too.
 */
function ToolApproval(props: ToolApprovalProps) {
  const { request, state: appState, expiresAt, onApprove, onReject, labels: labelsProp, className } = props
  const text: ToolApprovalBaseText = props.text
  const labels = { ...toolApprovalLabels, ...labelsProp }
  const level = props.headingLevel ?? 3
  const Heading = headings[level]
  const Sub = level === 2 ? "h3" : "h4"
  const titleId = useId()
  const summaryId = useId()
  const argumentsId = useId()
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const target = { id: request.id, revision: request.revision }
  const handle = usePrimitive(toolApproval, {
    requestKey: requestKey(request),
    target,
    state: appState,
    onApprove,
    onReject,
    changedAnnouncement: text.changed,
    expiredAnnouncement: text.expired,
    description: [
      { value: "tool", label: `${request.tool.title} (${request.tool.name})` },
      { value: "risk", label: [request.risk.label, request.risk.description].filter(Boolean).join(": ") },
      ...(request.rows ?? []).map((row, index) => ({
        value: `row-${String(index)}`,
        label: `${row.label}: ${row.value}`,
      })),
      { value: "arguments", label: request.argumentsJson },
      { value: "state", label: appState },
    ],
  })
  const { api } = handle
  const expiry = expiresAt instanceof Date ? expiresAt.getTime() : expiresAt
  useExpiry(expiry, () => {
    api.expire()
  })
  useToolApprovalGuard(actions, () => {
    api.shifted()
  })

  const decide = (
    decision: typeof ToolApprovalDecision.approve | typeof ToolApprovalDecision.reject,
    event?: Event,
  ) => {
    const result = decision === ToolApprovalDecision.approve ? api.approve(event) : api.reject(event)
    if (result instanceof Promise) result.then(undefined, ignoreRefusal)
    return result
  }

  const reviewAgain = (event: Event) => {
    if (!api.acknowledge(event)) return
    actions?.ownerDocument.getElementById(`${argumentsId}-text`)?.focus()
  }

  return usePart(
    handle,
    "root",
    {},
    {
      ...rootAttributes,
      tabIndex: -1,
      "aria-labelledby": titleId,
      className: cn("@container flex min-w-0 flex-col gap-group outline-none", className),
      children: (state: ToolApprovalStore & { changed: boolean }) => {
        const outcome = outcomeText(state, text)
        const open = outcome === null
        const look = appState === ToolApprovalState.pending ? outcomeLook.expired : outcomeLook[appState]
        const approveOff = !open || state.changed || state.pending !== null || state.sent !== null
        const decisionOff = !open || state.pending !== null || state.sent !== null
        const approveButton = (
          <Button
            data-agent-hidden=""
            data-decision="approve"
            variant={request.risk.tone === Tone.destructive ? "destructive" : "default"}
            className="flex-1 narrow:w-full narrow:flex-none pointer-coarse:h-(--control-height-touch)"
            disabled={approveOff}
            focusableWhenDisabled
            loading={state.pending === ToolApprovalDecision.approve || state.sent === ToolApprovalDecision.approve}
            onKeyDown={ignoreHeldKey}
            onClick={(event) => decide("approve", event.nativeEvent)}
          >
            <CheckIcon />
            {text.approve}
          </Button>
        )
        const rejectButton = (
          <Button
            data-agent-hidden=""
            data-decision="reject"
            variant="outline"
            className="flex-1 narrow:w-full narrow:flex-none pointer-coarse:h-(--control-height-touch)"
            disabled={decisionOff}
            focusableWhenDisabled
            loading={state.pending === ToolApprovalDecision.reject || state.sent === ToolApprovalDecision.reject}
            onKeyDown={ignoreHeldKey}
            onClick={(event) => decide("reject", event.nativeEvent)}
          >
            <XIcon />
            {text.reject}
          </Button>
        )
        return (
          <>
            <div data-slot="tool-approval-header" className="flex min-w-0 flex-col gap-inline">
              <div className="flex min-w-0 flex-wrap items-center gap-items">
                <Heading id={titleId} className="min-w-0 text-title-sm wrap-anywhere">
                  <VisibleText text={request.tool.title} />
                </Heading>
                <Badge tone={request.risk.tone}>
                  <VisibleText text={request.risk.label} />
                </Badge>
              </div>
              <code className="w-fit max-w-full font-mono text-caption text-muted-foreground wrap-anywhere">
                <VisibleText text={request.tool.name} />
              </code>
              {request.risk.description === undefined ? null : (
                <p className="text-body-sm text-muted-foreground">
                  <VisibleText text={request.risk.description} />
                </p>
              )}
              {request.retryOf === undefined ? null : <RetryOf retryOf={request.retryOf} />}
            </div>
            {state.changed && open ? (
              <Alert
                data-slot="tool-approval-changed"
                tone="warning"
                action={
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={(event) => {
                      reviewAgain(event.nativeEvent)
                    }}
                  >
                    {text.reviewAgain}
                  </Button>
                }
              >
                <TriangleAlertIcon />
                <AlertDescription className="text-foreground">{text.changed}</AlertDescription>
              </Alert>
            ) : null}
            {request.rows && request.rows.length > 0 ? (
              <SummaryRows rows={request.rows} heading={text.summary} headingId={summaryId} as={Sub} />
            ) : null}
            <ExactArguments
              text={request.argumentsJson}
              heading={text.arguments}
              headingId={argumentsId}
              as={Sub}
              copyLabel={labels.copy}
              copiedLabel={labels.copied}
            />
            {open && expiry !== undefined && text.expiresIn ? (
              <ExpiryCountdown data-slot="tool-approval-countdown" expiresAt={expiry} expiresIn={text.expiresIn} />
            ) : null}
            {state.error === null ? null : (
              <Alert data-slot="tool-approval-error" tone="destructive" live>
                <AlertDescription className="text-foreground">
                  {rejectionContent(state.error, text.error)}
                </AlertDescription>
              </Alert>
            )}
            {outcome === null ? (
              <div
                ref={focusRootWhenActionsLeave}
                data-slot="tool-approval-actions"
                className="flex flex-wrap items-center gap-items"
              >
                <div ref={setActions} className="flex min-w-0 flex-1 gap-items narrow:flex-col-reverse">
                  {props.agentApproval === ToolAgentApproval.confirm ? (
                    <>
                      <AgentDecision
                        decide={(event) => decide("reject", event)}
                        agentConfirm={props.text.rejectAgentConfirm}
                        label={text.reject}
                      >
                        {rejectButton}
                      </AgentDecision>
                      <AgentDecision
                        decide={(event) => decide("approve", event)}
                        agentConfirm={props.text.approveAgentConfirm}
                        label={text.approve}
                      >
                        {approveButton}
                      </AgentDecision>
                    </>
                  ) : (
                    <>
                      {rejectButton}
                      {approveButton}
                    </>
                  )}
                </div>
              </div>
            ) : (
              <Alert data-slot="tool-approval-outcome" tone={look.tone} live>
                {look.icon}
                <AlertDescription className="text-foreground">{outcome}</AlertDescription>
              </Alert>
            )}
          </>
        )
      },
    },
  )
}

export { ToolApproval, toolApprovalLabels }
export type {
  ToolApprovalLabels,
  ToolApprovalProps,
  ToolApprovalRequest,
  ToolApprovalRow,
  ToolApprovalState,
  ToolApprovalTarget,
}
