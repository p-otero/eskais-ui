import { AgentTaskProposalsRoot } from "@/components/ui/agent-task-board-root"
import { parseActionRefusal } from "@/lib/action-refusal"
import { agentTaskBoardLabels } from "@/lib/agent-task-board-labels"
import type { TaskView } from "@/lib/agent-task-types"

import { agent, approval, onApprovalAsked } from "../agent"
import type { RunPhase } from "./agent-phase"

const labels = agentTaskBoardLabels.proposals

type Decide = (id: string) => Promise<void>

type ProposalDecisionsProps = {
  label: string
  task: TaskView
  onApprove: Decide
  onReject: Decide
}

function ProposalDecisions({ label, task, onApprove, onReject }: ProposalDecisionsProps) {
  return (
    <AgentTaskProposalsRoot
      aria-label={label}
      className="sr-only"
      tasks={[task]}
      mode="live"
      agentConfirm={labels.agentConfirm}
      onApproveProposal={(id) => onApprove(id)}
      onRejectProposal={(id) => onReject(id)}
    />
  )
}

type SeenControl = { component: string; label: string; confirm: boolean }

type AgentRunStep =
  | { phase: typeof RunPhase.read; controls: SeenControl[] }
  | { phase: typeof RunPhase.act; call: string }
  | { phase: typeof RunPhase.confirm; sentence: string }
  | { phase: typeof RunPhase.result; ok: boolean; message?: string }

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })

const registered = (group: string, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    let frames = 0
    const check = () => {
      if (signal.aborted || agent.snapshot().some((entry) => entry.label === group && !entry.offPage)) {
        resolve()
      } else if (++frames > 120) {
        reject(new Error(`"${group}" never reached the agent bridge.`))
      } else {
        requestAnimationFrame(check)
      }
    }
    check()
  })

function controlsFor(taskId: string, group: string): SeenControl[] {
  return agent
    .snapshot()
    .filter((entry) => !entry.offPage && (entry.label === group || entry.label?.includes(taskId)))
    .map((entry) => ({
      component: entry.component,
      label: entry.label ?? entry.ref,
      confirm: entry.confirm !== undefined,
    }))
}

type RunOptions = {
  taskId: string
  /** The accessible name of the rendered `ProposalDecisions`. */
  group: string
  onStep: (step: AgentRunStep) => void
  signal: AbortSignal
  paceMs?: number
}

/** Reads the card, asks the proposals group to approve, and reports each step; the bridge waits for the person. */
async function runAgent({ taskId, group, onStep, signal, paceMs = 700 }: RunOptions) {
  const report = (step: AgentRunStep) => {
    if (!signal.aborted) onStep(step)
  }
  signal.addEventListener("abort", () => approval.controller.close(), {
    once: true,
  })
  await registered(group, signal)
  report({ phase: "read", controls: controlsFor(taskId, group) })
  await pause(paceMs, signal)
  if (signal.aborted) return
  report({ phase: "act", call: `approveProposal("${taskId}")` })
  await pause(paceMs, signal)
  if (signal.aborted) return
  const stopListening = onApprovalAsked((sentence) => report({ phase: "confirm", sentence }))
  try {
    const result = await agent.act({
      steps: [{ ref: group, action: "approveProposal", args: [taskId] }],
    })
    const message = result.error?.message
    report({
      phase: "result",
      ok: result.ok,
      message: message && (parseActionRefusal(message)?.text ?? message),
    })
  } finally {
    stopListening()
  }
}

export { ProposalDecisions, runAgent }
export type { AgentRunStep, SeenControl }
