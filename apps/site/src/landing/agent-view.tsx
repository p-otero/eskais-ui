import { useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { CodeBlock } from "@/components/ui/code-block"
import { TaskCard } from "@/components/ui/task-card"
import { agentTaskBoardLabels } from "@/lib/agent-task-board-labels"
import { TaskStatus, type TaskView } from "@/lib/agent-task-types"

import { GENERATED_AT, sampleStages, sampleTasks } from "../examples/fixtures"
import type { AgentRunStep, SeenControl } from "./agent-run"
import { agentCode } from "./agent-view-sample"
import { LandingSection } from "./landing-section"
import { RunPhase } from "./agent-phase"

const LayerState = { active: "active", done: "done", next: "next" } as const

type AgentRunModule = typeof import("./agent-run")

const proposal = sampleTasks.find((task) => task.id === "T-011") ?? sampleTasks[0]!
const labels = agentTaskBoardLabels.proposals
const decisionsLabel = labels.group
const needsPerson = " · needs a person"
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const phases = [RunPhase.read, RunPhase.act, RunPhase.confirm, RunPhase.result] as const
export const Phase = {
  idle: "idle",
  loading: "loading",
} as const
export type Phase = (typeof Phase)[keyof typeof Phase] | (typeof phases)[number]

type Run = {
  phase: Phase
  controls?: SeenControl[]
  call?: string
  sentence?: string
  outcome?: { ok: boolean; message?: string }
}

const idle: Run = { phase: "idle" }

function advance(run: Run, step: AgentRunStep): Run {
  switch (step.phase) {
    case "read":
      return { ...run, phase: "read", controls: step.controls }
    case "act":
      return { ...run, phase: "act", call: step.call }
    case "confirm":
      return { ...run, phase: "confirm", sentence: step.sentence }
    case "result":
      return {
        ...run,
        phase: "result",
        outcome: { ok: step.ok, message: step.message },
      }
  }
}

type Line = { term: string; value: string }
type Layer = {
  phase: (typeof phases)[number]
  name: string
  source: string
  lines: Line[]
}

function readLines(task: TaskView, run: Run): Line[] {
  if (run.controls) {
    return run.controls.map((control) => ({
      term: control.component,
      value: `"${control.label}"${control.confirm ? needsPerson : ""}`,
    }))
  }
  return task.status === TaskStatus.proposed
    ? [
        {
          term: "button",
          value: `"${agentTaskBoardLabels.card.open(task.id, task.title)}"`,
        },
        {
          term: "button",
          value: `"${labels.approveName(task.id)}"${needsPerson}`,
        },
        { term: "alert-dialog", value: `"${labels.rejectName(task.id)}"` },
        {
          term: "agent-task-proposals",
          value: `"${decisionsLabel}"${needsPerson}`,
        },
      ]
    : [
        { term: "status", value: task.status },
        { term: "button", value: "none left: the proposal is decided" },
      ]
}

function resultLines(task: TaskView, run: Run): Line[] {
  const { outcome } = run
  if (!outcome) {
    return [
      { term: "approved", value: "the card's new status" },
      { term: "denied", value: "the step fails with why, and nothing changes" },
    ]
  }
  const status = {
    term: "status",
    value: task.status === TaskStatus.proposed && outcome.ok ? "approving…" : task.status,
  }
  return outcome.ok
    ? [{ term: "ok", value: "true" }, status]
    : [{ term: "ok", value: "false" }, { term: "error", value: outcome.message ?? "refused" }, status]
}

function layersFor(task: TaskView, run: Run): Layer[] {
  return [
    {
      phase: "read",
      name: "Read",
      source: "agent.snapshot()",
      lines: readLines(task, run),
    },
    {
      phase: "act",
      name: "Act",
      source: "agent.act()",
      lines: run.call
        ? [{ term: "agent-task-proposals", value: run.call }]
        : [
            {
              term: "agent-task-proposals",
              value: "approveProposal(id), rejectProposal(id)",
            },
          ],
    },
    {
      phase: "confirm",
      name: "Confirm",
      source: "data-agent-confirm",
      lines: run.sentence
        ? [
            { term: "action", value: run.sentence },
            {
              term: run.outcome ? "answer" : "waiting",
              value: run.outcome ? (run.outcome.ok ? "approved" : "denied") : "for you to approve or deny it",
            },
          ]
        : [
            { term: "mark", value: labels.agentConfirm },
            {
              term: "then",
              value: "the step waits for a person to approve it",
            },
          ],
    },
    {
      phase: "result",
      name: "Result",
      source: "the step's result",
      lines: resultLines(task, run),
    },
  ]
}

function statusText(task: TaskView, run: Run) {
  switch (run.phase) {
    case "idle":
      return task.status === TaskStatus.proposed
        ? "Runs the agent bridge against this card. Nothing happens without you."
        : "A person pressed it, so nothing waited."
    case "loading":
      return "Loading the agent."
    case "read":
      return "The agent read the card's controls by name."
    case "act":
      return "The agent calls approveProposal."
    case "confirm":
      return "Approving starts agents, so the step waits for you."
    case "result":
      return run.outcome?.ok
        ? "You approved it, and the proposal moved on."
        : "The step failed, so the card stays as it was."
  }
}

type Decide = (id: string) => Promise<void>

function LiveCard({
  task,
  runtime,
  onApprove,
  onReject,
}: {
  task: TaskView
  runtime: AgentRunModule | null
  onApprove: Decide
  onReject: Decide
}) {
  return (
    <div className="relative isolate flex flex-col gap-group px-section py-section">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-grid-lines" />
      <div className="flex items-center justify-between font-mono text-caption tracking-meta text-muted-foreground uppercase">
        <span>TaskCard · live</span>
        <span>{task.status === TaskStatus.proposed ? "waits for a person" : `moved to ${task.status}`}</span>
      </div>
      <div className="border border-dashed border-input-strong p-inline">
        <TaskCard
          task={task}
          mode="live"
          now={GENERATED_AT}
          locale="en-US"
          timeZone="UTC"
          stages={sampleStages}
          onApproveProposal={onApprove}
          onRejectProposal={onReject}
        />
        {runtime && (
          <runtime.ProposalDecisions label={decisionsLabel} task={task} onApprove={onApprove} onReject={onReject} />
        )}
      </div>
      <CodeBlock title="In your app" code={agentCode} language="ts" />
    </div>
  )
}

function AgentView() {
  const [task, setTask] = useState<TaskView>(proposal)
  const [run, setRun] = useState<Run>(idle)
  const [runtime, setRuntime] = useState<AgentRunModule | null>(null)
  const current = useRef<AbortController | null>(null)

  const decide = (status: TaskView["status"]) =>
    setTask((previous) => ({ ...previous, status, decisionNeeded: undefined }))
  const approve = async () => {
    await wait(600)
    decide("todo")
  }
  const reject = async () => {
    await wait(400)
    decide("cancelled")
  }

  async function start() {
    const controller = new AbortController()
    current.current = controller
    setRun({ phase: "loading" })
    const module = runtime ?? (await import("./agent-run"))
    setRuntime(module)
    await module
      .runAgent({
        taskId: proposal.id,
        group: decisionsLabel,
        onStep: (step) => setRun((previous) => advance(previous, step)),
        signal: controller.signal,
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const message = error instanceof Error ? error.message : String(error)
        setRun((previous) => ({
          ...previous,
          phase: "result",
          outcome: { ok: false, message },
        }))
      })
  }

  function reset() {
    current.current?.abort()
    current.current = null
    setRun(idle)
    setTask(proposal)
  }

  const started = run.phase !== Phase.idle || task.status !== TaskStatus.proposed
  const active = phases.findIndex((phase) => phase === run.phase)

  return (
    <LandingSection
      id="agent-view"
      title="Every control tells an agent what it can do, and what needs you."
      description="An agent reads each control by its role and name, runs the actions a component declares, gets a reason when one can't run, and waits for a person before anything destructive."
    >
      <div className="grid grid-cols-2 border max-lg:grid-cols-1">
        <LiveCard task={task} runtime={runtime} onApprove={approve} onReject={reject} />
        <div className="flex flex-col border-s max-lg:border-s-0 max-lg:border-t">
          <dl className="flex flex-1 flex-col" aria-label="What the agent does">
            {layersFor(task, run).map((layer, index) => {
              const state =
                active === -1
                  ? undefined
                  : index === active
                    ? LayerState.active
                    : index < active
                      ? LayerState.done
                      : LayerState.next
              return (
                <div
                  key={layer.name}
                  data-state={state}
                  aria-current={state === LayerState.active ? "step" : undefined}
                  className="grid grid-cols-4 gap-group border-b border-s-2 border-s-transparent px-section py-group transition-colors duration-micro ease-standard last:border-b-0 data-[state=active]:border-s-foreground data-[state=active]:bg-muted data-[state=next]:text-muted-foreground max-sm:grid-cols-1 max-sm:gap-items"
                >
                  <dt className="flex flex-col gap-inline">
                    <span className="text-title-sm">{layer.name}</span>
                    <span className="font-mono text-caption text-muted-foreground">{layer.source}</span>
                  </dt>
                  <dd className="col-span-3 flex min-w-0 flex-col gap-inline font-mono text-body-sm max-sm:col-span-1">
                    {layer.lines.map((line) => (
                      <span key={line.term + line.value} className="break-words">
                        <span className="text-muted-foreground">{line.term}</span> {line.value}
                      </span>
                    ))}
                  </dd>
                </div>
              )
            })}
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-items border-t px-section py-group">
            <output className="min-w-0 flex-1 text-body-sm text-muted-foreground">{statusText(task, run)}</output>
            {started ? (
              <Button variant="outline" size="sm" onClick={reset}>
                Reset the demo
              </Button>
            ) : (
              <Button size="sm" onClick={() => void start()}>
                Run the agent
              </Button>
            )}
          </div>
        </div>
      </div>
    </LandingSection>
  )
}

export { AgentView }
