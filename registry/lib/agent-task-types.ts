import type { Quantity } from "@/lib/quantity"
import type { Attachment } from "@/components/ui/attachments"

/** How a task's check ended: passed, failed, or wasn't run. */
export const CheckResult = { pass: "pass", fail: "fail", notRun: "not_run" } as const
export type CheckResult = (typeof CheckResult)[keyof typeof CheckResult]
/** How an acceptance criterion stands: passed, failed, or not verified yet. */
export const AcceptanceResult = { pass: "pass", fail: "fail", unverified: "unverified" } as const
export type AcceptanceResult = (typeof AcceptanceResult)[keyof typeof AcceptanceResult]

/** The usual kinds of attempt; an app may name its own. */
export const AttemptKind = {
  implementation: "implementation",
  integration: "integration",
  research: "research",
  design: "design",
  review: "review",
} as const
export type AttemptKind = (typeof AttemptKind)[keyof typeof AttemptKind]

/** Whether a person reviews a proposed task before agents run it. */
export const AnalysisMode = { review: "review", autonomous: "autonomous" } as const
export type AnalysisMode = (typeof AnalysisMode)[keyof typeof AnalysisMode]

export const TaskStatus = {
  proposed: "proposed",
  todo: "todo",
  working: "working",
  review: "review",
  blocked: "blocked",
  done: "done",
  cancelled: "cancelled",
} as const
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus]

export const AttemptStatus = {
  dispatching: "dispatching",
  active: "active",
  succeeded: "succeeded",
  failed: "failed",
  cancelled: "cancelled",
  superseded: "superseded",
  unknown: "unknown",
} as const
export type AttemptStatus = (typeof AttemptStatus)[keyof typeof AttemptStatus]

export const Liveness = {
  running: "running",
  idle: "idle",
  waitingInput: "waiting_input",
  suspectDead: "suspect_dead",
  finished: "finished",
} as const
export type Liveness = (typeof Liveness)[keyof typeof Liveness]

export const ContextMode = {
  fresh: "fresh",
  reuse: "reuse",
  fork: "fork",
  compact: "compact",
} as const
export type ContextMode = (typeof ContextMode)[keyof typeof ContextMode]

interface AgentRef {
  /** Provider id, such as "codex" or "claudeAgent". */
  provider: string
  /** Exact model id; can be long. */
  model: string
  /** Reasoning effort; the name varies by provider ("effort", "reasoningEffort", "thinking"). */
  effort?: { name: string; value: string }
  /** Machine the agent ran on, when it isn't the local one. */
  environment?: string
  /** Short display name. */
  label?: string
  /** Overrides the provider's avatar for this agent; `src` may be a data URI. */
  avatar?: { src?: string }
}

interface UsageSummary {
  inputTokens: Quantity
  outputTokens: Quantity
  cacheReadTokens: Quantity
  cacheWriteTokens: Quantity
  reasoningTokens: Quantity
  /** Equivalent API cost in USD, usually estimated. */
  costUsd: Quantity
  durationMs?: Quantity
  activeMs?: Quantity
}

interface ThreadRef {
  id: string
  title?: string
  /** May use a custom scheme, such as t3-thread://. */
  href?: string
}

interface AttemptView {
  id: string
  kind: AttemptKind | (string & {})
  status: AttemptStatus
  profile?: string
  /** What was requested. */
  configured: AgentRef
  /** What actually ran; may differ from `configured`. */
  executed?: AgentRef
  /** Routes discarded before this one. */
  fallbacks?: { agent: AgentRef; reason: string }[]
  contextMode?: ContextMode
  /** Origin thread when `contextMode` is "reuse" or "fork". */
  sourceThread?: ThreadRef
  /** One line: why this model, or why delegate. */
  reason?: string
  repairOf?: string
  thread?: ThreadRef
  /** ISO 8601 UTC. */
  startedAt: string
  /** ISO 8601 UTC. */
  endedAt?: string
  /** Always computed by the data source; components never derive it from times. */
  liveness?: Liveness
  /** Why the data source reached its `liveness` verdict, in one line ("No output for 25 min; process still alive"). Task cards show it in a tooltip on a waiting or stuck attempt. */
  livenessEvidence?: string
  /** ISO 8601 UTC. */
  lastActivityAt?: string
  usage?: UsageSummary
  checks?: { name: string; result: CheckResult; note?: string }[]
  commits?: string[]
  blocker?: { kind: string; summary: string; retryAt?: string }
}

/** What a task links to. */
export const TaskLinkKind = {
  pullRequest: "pull-request",
  branch: "branch",
  commit: "commit",
  issue: "issue",
  external: "external",
} as const
export type TaskLinkKind = (typeof TaskLinkKind)[keyof typeof TaskLinkKind]

/** Where a linked pull request stands. */
export const TaskLinkState = {
  draft: "draft",
  open: "open",
  merged: "merged",
  closed: "closed",
} as const
export type TaskLinkState = (typeof TaskLinkState)[keyof typeof TaskLinkState]

interface TaskLink {
  kind: TaskLinkKind
  href: string
  label: string
  state?: TaskLinkState
}

/** Where the task's work is in a pipeline; `stage` is the id of one of the board's `stages`. */
interface TaskLocation {
  stage: string
  /** What the stage stands for, like the deployment or the pull request. */
  href?: string
}

/**
 * The app's own fields on a task, for what the board doesn't model. Empty here: add them to your copy, or augment it
 * where they're used (`declare module "@/lib/agent-task-types" { interface TaskExtra { awaitingApproval?: boolean } }`).
 * The board passes them through untouched to every callback that receives the task.
 */
interface TaskExtra {}

interface TaskView {
  id: string
  title: string
  goal?: string
  project?: string
  status: TaskStatus
  /** Derived; only meaningful for "todo": ready versus waiting on a dependency. */
  ready?: boolean
  /** Free text, not a closed set of roles. */
  profile?: string
  analysisMode?: AnalysisMode
  dependsOn: { id: string; title?: string; status: TaskStatus }[]
  acceptance: { text: string; result: AcceptanceResult; evidence?: string }[]
  /** Chronological. */
  attempts: AttemptView[]
  activeAttemptId?: string
  decisionNeeded?: string
  /** Task total, including repairs and reviews. */
  usage?: UsageSummary
  counts?: { attempts: number; repairs: number; reviews: number; humanInterventions: number }
  acceptedFirstPass?: boolean
  labels?: string[]
  /** Pull requests, branches, commits, issues and other pages about the task. */
  links?: TaskLink[]
  /** Screenshots and files; images open in a lightbox. */
  attachments?: Attachment[]
  location?: TaskLocation
  /** ISO 8601 UTC. */
  updatedAt: string
  /** The app's own fields: see `TaskExtra`. */
  extra?: TaskExtra
}

/** The agent that actually ran, or the configured one when that isn't known. */
function effectiveAgent(attempt: AttemptView): AgentRef {
  return attempt.executed ?? attempt.configured
}

/** True when the agent that ran differs from the one requested. */
function agentDiffers(attempt: AttemptView): boolean {
  const { executed, configured } = attempt
  return (
    executed !== undefined &&
    (executed.provider !== configured.provider ||
      executed.model !== configured.model ||
      executed.effort?.value !== configured.effort?.value)
  )
}

export { agentDiffers, effectiveAgent }
export type { AgentRef, AttemptView, TaskExtra, TaskLink, TaskLocation, TaskView, ThreadRef, UsageSummary }
