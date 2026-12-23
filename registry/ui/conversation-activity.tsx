"use client"

import { useId, useRef, type ReactNode } from "react"
import { BanIcon, BrainIcon, CheckIcon, ChevronDownIcon, CircleAlertIcon, WrenchIcon } from "lucide-react"

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { useAnnounceChange } from "@/components/ui/use-announce-change"
import { useElapsedSeconds } from "@/components/ui/use-elapsed-seconds"
import { formatDuration } from "@/lib/duration-text"
import { toTime, type Instant } from "@/lib/time"
import { cn } from "@/lib/utils"

export const ConversationActivityKind = { thinking: "thinking", tool: "tool" } as const
export type ConversationActivityKind = (typeof ConversationActivityKind)[keyof typeof ConversationActivityKind]
export const ConversationActivityState = {
  running: "running",
  done: "done",
  failed: "failed",
  cancelled: "cancelled",
} as const
export type ConversationActivityState = (typeof ConversationActivityState)[keyof typeof ConversationActivityState]

type ConversationActivityLabels = {
  /** Read before the title: "Tool: Search the docs". */
  kind: Record<ConversationActivityKind, string>
  /** Read after it, and announced when the activity starts and ends. */
  state: Record<ConversationActivityState, string>
}

const conversationActivityLabels: ConversationActivityLabels = {
  kind: { thinking: "Thinking", tool: "Tool" },
  state: { running: "running", done: "done", failed: "failed", cancelled: "cancelled" },
}

type ConversationActivityProps = {
  kind: ConversationActivityKind
  state: ConversationActivityState
  /** What it is, like a tool's name and what it was asked. */
  title: ReactNode
  /** A short line beside the title, like a result's size; one line, cut when it doesn't fit. */
  detail?: ReactNode
  /** When it started: while running, the time since shows beside it. */
  startedAt?: Instant
  /** Its details, like the tool's arguments and output, behind a disclosure that starts closed. */
  children?: ReactNode
  defaultOpen?: boolean
  labels?: Partial<ConversationActivityLabels>
  className?: string
}

const stateIcons = {
  done: <CheckIcon className="text-success" />,
  failed: <CircleAlertIcon className="text-destructive" />,
  cancelled: <BanIcon className="text-muted-foreground" />,
} satisfies Record<Exclude<ConversationActivityState, typeof ConversationActivityState.running>, ReactNode>

const kindIcons = {
  thinking: <BrainIcon />,
  tool: <WrenchIcon />,
} satisfies Record<ConversationActivityKind, ReactNode>

const rowClassName =
  "flex min-h-control w-full min-w-0 items-center gap-inline rounded-control px-inset-item text-start text-body-sm text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0"

function Elapsed({ startedAt }: { startedAt: Instant }) {
  const seconds = useElapsedSeconds(toTime(startedAt), true)
  return (
    <span aria-hidden="true" className="ms-auto shrink-0 font-mono text-caption tabular-nums">
      {formatDuration(seconds)}
    </span>
  )
}

/**
 * A step of the agent's work in a thread, like thinking or a tool call: one row whose icon and state change in place,
 * so the thread doesn't move when it ends. Its start and its end are each announced once; nothing in between.
 */
function ConversationActivity({
  kind,
  state,
  title,
  detail,
  startedAt,
  children,
  defaultOpen,
  labels: labelsProp,
  className,
}: ConversationActivityProps) {
  const labels = {
    kind: { ...conversationActivityLabels.kind, ...labelsProp?.kind },
    state: { ...conversationActivityLabels.state, ...labelsProp?.state },
  }
  const titleRef = useRef<HTMLSpanElement>(null)
  const titleId = useId()
  useAnnounceChange(
    state,
    () => `${labels.kind[kind]}: ${titleRef.current?.textContent ?? ""}, ${labels.state[state]}`,
    { onMount: state === ConversationActivityState.running },
  )

  const row = (
    <>
      <span aria-hidden="true" className="flex shrink-0 items-center gap-inline">
        {kindIcons[kind]}
        {state === ConversationActivityState.running ? <Spinner size="sm" /> : stateIcons[state]}
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-inline">
        <span className="sr-only">{labels.kind[kind]}: </span>
        <span ref={titleRef} id={titleId} className="min-w-0 truncate font-medium text-foreground">
          {title}
        </span>
        <span className="sr-only">, {labels.state[state]}</span>
        {detail === undefined ? null : <span className="min-w-0 truncate">{detail}</span>}
      </span>
      {state === ConversationActivityState.running && startedAt !== undefined ? (
        <Elapsed startedAt={startedAt} />
      ) : null}
    </>
  )

  const shared = {
    "data-slot": "conversation-activity",
    "data-kind": kind,
    "data-state": state,
    "aria-live": "off" as const,
  }

  if (children === undefined || children === null || children === false) {
    return (
      <div {...shared} className={cn("flex shrink-0 flex-col", className)}>
        <div className={rowClassName}>{row}</div>
      </div>
    )
  }
  return (
    <Collapsible
      {...shared}
      defaultOpen={defaultOpen}
      render={(part) => <div {...part} data-slot="conversation-activity" />}
      className={cn("shrink-0", className)}
    >
      <CollapsibleTrigger className={cn(rowClassName, "group/activity hover:text-accent-foreground")}>
        {row}
        <ChevronDownIcon
          aria-hidden="true"
          className="transition-transform duration-micro ease-standard group-data-open/activity:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel aria-labelledby={titleId}>
        <div className="flex flex-col gap-items ms-items border-s ps-items pt-inline text-body-sm">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

export { ConversationActivity, conversationActivityLabels }
export type { ConversationActivityLabels, ConversationActivityProps }
